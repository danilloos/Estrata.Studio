import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 2b: a leitura das fichas de VÁRIOS lotes passa pela conexão do dono (postgres.js), que devolve `date` como
 * objeto `Date` e `numeric` como texto; a API de dados devolve texto de data e número. A simulação aqui devolve
 * o tipo REAL do driver e passa pela cadeia inteira até a palavra da situação (mesma lição do Q-01).
 */
type Resp = { data: unknown; error: unknown };
let result: Resp;
const filtros: Array<[string, ...unknown[]]> = [];
let tabelas: string[] = [];

const builder: Record<string, unknown> = {
  eq: (...a: unknown[]) => (filtros.push(["eq", ...a]), builder),
  in: (...a: unknown[]) => (filtros.push(["in", ...a]), builder),
  is: (...a: unknown[]) => (filtros.push(["is", ...a]), builder),
  order: () => builder,
  then: (resolve: (v: Resp) => void) => resolve(result),
};
const cliente = { from: (t: string) => (tabelas.push(t), { select: () => builder }) };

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

import { listFichasMediaDosLotes } from "../detalhe/queries";
import { situacoesLaboratorioDosLotes } from "../detalhe/media";

const linha = (lote: string, i: number, data: unknown, desvio: unknown = 0.1, fe = "FE20") => ({
  id: `${lote}-f${i}`,
  lote_usinagem_id: lote,
  codigo_exibicao: `C${i}`,
  fe_code: fe,
  status: "validado",
  data_coleta: data,
  resultado_calc: { [fe === "FE20" ? "tl_delta_projeto" : "espessura_desvio_pct"]: desvio },
});
const date = (d: string) => new Date(`${d}T00:00:00.000Z`);
const fichasDoLote = (lote: string, mk: (d: string) => unknown, desvio: unknown = 0.1) =>
  [1, 2, 3, 4].flatMap((i) => [
    linha(lote, i, mk(`2026-11-0${i}`), desvio, "FE20"),
    linha(lote, i + 10, mk(`2026-11-0${i}`), 1, "FE22"),
  ]);

beforeEach(() => {
  result = { data: [], error: null };
  filtros.length = 0;
  tabelas = [];
});

describe("listFichasMediaDosLotes (conexão do dono)", () => {
  it("uma só leitura da tabela de fichas, travada nos lotes pedidos e na obra", async () => {
    await listFichasMediaDosLotes(["a", "b", "c"], "obra-1");
    expect(tabelas).toEqual(["ficha_en_saio"]);
    expect(filtros).toContainEqual(["in", "lote_usinagem_id", ["a", "b", "c"]]);
    expect(filtros).toContainEqual(["eq", "obra_id", "obra-1"]);
  });

  it("Date do driver direto vira texto AAAA-MM-DD e agrupa por lote", async () => {
    result.data = [...fichasDoLote("a", date), ...fichasDoLote("b", date)];
    const { porLote, leituraFalhou } = await listFichasMediaDosLotes(["a", "b"], "obra-1");
    expect(leituraFalhou).toBe(false);
    expect(porLote.get("a")?.teor).toHaveLength(4);
    expect(porLote.get("b")?.espessura).toHaveLength(4);
    expect(porLote.get("a")?.teor[0].dataColeta).toBe("2026-11-01");
    expect(typeof porLote.get("a")?.teor[0].dataColeta).toBe("string");
  });

  it("erro de leitura: marca a falha", async () => {
    result = { data: null, error: { message: "x" } };
    const r = await listFichasMediaDosLotes(["a"], "obra-1");
    expect(r.leituraFalhou).toBe(true);
  });
});

describe("da leitura do dono até a palavra (tipos do driver)", () => {
  // O desvio vem de `resultado_calc` (jsonb): o driver devolve NÚMERO nesse caso (numeric como texto só ocorre em
  // coluna `numeric`, que este caminho não lê). Por isso o desvio fica número nos dois caminhos e a data é o que muda.
  it("Date do driver dá a mesma palavra que data em texto da API de dados", async () => {
    result.data = [...fichasDoLote("a", date, 0.1), ...fichasDoLote("b", date, 0.5)];
    const dono = await situacoesLaboratorioDosLotes("obra-1", ["a", "b"]);
    result.data = [...fichasDoLote("a", (d) => d, 0.1), ...fichasDoLote("b", (d) => d, 0.5)];
    const api = await situacoesLaboratorioDosLotes("obra-1", ["a", "b"]);
    expect([...dono.entries()]).toEqual([...api.entries()]);
    expect(dono.get("a")).toBe("aprovado");
    expect(dono.get("b")).toBe("reprovado");
  });
});
