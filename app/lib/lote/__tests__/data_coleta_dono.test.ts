import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Q-01 (rodada r2): a conexão do dono (postgres.js) devolve `date` como objeto `Date`; a API de dados devolve
 * texto "AAAA-MM-DD". O mapeamento da linha para `FichaMediaLote` tem de normalizar para texto, senão
 * `criterioMediaLote` quebra em `localeCompare` (fiscal da usina com 2+ fichas validadas).
 *
 * Os testes antigos (`fichas_media_dono.test.ts`) simulam o dono devolvendo texto, por isso nunca pegaram.
 * Aqui a simulação devolve o tipo REAL do driver (Date) e passa pela cadeia inteira até a palavra da situação.
 */
type QueryResult = { data: unknown; error: unknown };
let result: QueryResult;

const builder: Record<string, unknown> = {
  eq: () => builder,
  in: () => builder,
  is: () => builder,
  order: () => builder,
  then: (resolve: (v: QueryResult) => void) => resolve(result),
};
const cliente = { from: () => ({ select: () => builder }) };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => cliente }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => cliente }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/limite_aceite/queries", () => ({
  getLimiteEfetivo: async (_o: unknown, tipo: string) =>
    tipo === "tolerancia_teor_contrato"
      ? { tolerancia_pct: 0.3, tolerancia_media_pct: 0.3 }
      : { tol_percent: 5, tol_media_percent: 5, janela_m: 100 },
}));

import { listFichasMediaDoLote } from "../detalhe/queries";
import { situacaoLaboratorioLote } from "../detalhe/media";

const linha = (i: number, data: unknown, fe = "FE20", desvio = 0.1) => ({
  id: `f${i}`,
  codigo_exibicao: `C${i}`,
  fe_code: fe,
  status: "validado",
  data_coleta: data,
  resultado_calc: { [fe === "FE20" ? "tl_delta_projeto" : "espessura_desvio_pct"]: desvio },
});
const comoDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

beforeEach(() => {
  result = { data: [], error: null };
});

describe("data_coleta na fronteira do banco (Q-01)", () => {
  it("Date do driver direto vira texto AAAA-MM-DD", async () => {
    result.data = [linha(1, comoDate("2026-11-10"))];
    const r = await listFichasMediaDoLote("lote-1", { comoDono: { obraId: "obra-1" } });
    expect(r.teor[0].dataColeta).toBe("2026-11-10");
    expect(typeof r.teor[0].dataColeta).toBe("string");
  });

  it("texto da API de dados continua igual", async () => {
    result.data = [linha(1, "2026-11-10")];
    const r = await listFichasMediaDoLote("lote-1");
    expect(r.teor[0].dataColeta).toBe("2026-11-10");
  });

  it("Date e texto dão exatamente o mesmo resultado", async () => {
    result.data = [linha(1, comoDate("2026-11-10")), linha(2, comoDate("2026-11-12"))];
    const dono = await listFichasMediaDoLote("l", { comoDono: { obraId: "o" } });
    result.data = [linha(1, "2026-11-10"), linha(2, "2026-11-12")];
    const api = await listFichasMediaDoLote("l");
    expect(dono).toEqual(api);
  });
});

describe("situação do laboratório com a conexão do dono devolvendo Date", () => {
  const quatro = (datas: string[]) => datas.map((d, i) => linha(i + 1, comoDate(d)));

  it.each([
    ["2 fichas, datas diferentes", ["2026-11-01", "2026-11-02"], "aguardando"],
    ["2 fichas, datas iguais", ["2026-11-01", "2026-11-01"], "aguardando"],
    ["3 fichas, datas diferentes", ["2026-11-01", "2026-11-02", "2026-11-03"], "aguardando"],
    ["3 fichas, datas iguais", ["2026-11-01", "2026-11-01", "2026-11-01"], "aguardando"],
    ["4 fichas, datas diferentes", ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"], "aprovado"],
    ["4 fichas, datas iguais", ["2026-11-01", "2026-11-01", "2026-11-01", "2026-11-01"], "aprovado"],
  ])("%s", async (_n, datas, esperado) => {
    result.data = [...quatro(datas), ...datas.map((d, i) => linha(i + 10, comoDate(d), "FE22", 1))];
    expect(await situacaoLaboratorioLote("obra-1", "lote-1")).toBe(esperado);
  });

  it("desvio fora da tolerância reprova (Date)", async () => {
    result.data = [
      ...quatro(["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"]).map((l) => ({
        ...l,
        resultado_calc: { tl_delta_projeto: 0.9 },
      })),
    ];
    expect(await situacaoLaboratorioLote("obra-1", "lote-1")).toBe("reprovado");
  });
});
