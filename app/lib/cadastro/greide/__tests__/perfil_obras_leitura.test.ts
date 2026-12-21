import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ rpc: vi.fn() }));
const warn = vi.hoisted(() => vi.fn());

/** Cadeia do supabase-js que pode ser esperada em qualquer ponto e devolve `resultado`. */
function cadeia(resultado: { data: unknown; error: unknown }) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order"]) c[m] = () => c;
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve(resultado).then(ok);
  return c;
}
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => cadeia({ data: tabela === "eixo_perfil" ? [{ km: 20, cota_m: 100 }] : [], error: null }),
    rpc: h.rpc,
  }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn } }));

import { carregarDadosTrecho } from "../queries";

const EIXO = "44444444-4444-4444-4444-444444444444";

/** Responde cada função do banco pelo nome. */
function responder(obras: { data: unknown; error: unknown }) {
  h.rpc.mockImplementation(async (nome: string) => (nome === "cadastro_perfil_obras" ? obras : { data: [], error: null }));
}

beforeEach(() => {
  h.rpc.mockReset();
  warn.mockReset();
});

describe("carregarDadosTrecho: obras de arte", () => {
  it("com linhas: chama a função do banco e devolve as obras com os nomes da tela", async () => {
    responder({
      data: [
        { obra_id: "a", nome: "Ponte do Rio Teste", tipo: "ponte", km_snv_ini: "50.300", km_snv_fim: 50.5, extensao_m: "200.00" },
        { obra_id: "b", nome: null, tipo: "passarela", km_snv_ini: 50.85, km_snv_fim: 51, extensao_m: null },
      ],
      error: null,
    });
    const r = await carregarDadosTrecho(EIXO, "OA");
    expect(h.rpc).toHaveBeenCalledWith("cadastro_perfil_obras", { p_eixo: EIXO, p_trecho: "OA" });
    expect(r.ok && r.dados.obras).toEqual([
      { kmInicial: 50.3, kmFinal: 50.5, nome: "Ponte do Rio Teste", tipo: "ponte", extensaoM: 200 },
      { kmInicial: 50.85, kmFinal: 51, nome: "", tipo: "passarela", extensaoM: null },
    ]);
  });

  it("sem linhas: lista vazia", async () => {
    responder({ data: [], error: null });
    const r = await carregarDadosTrecho(EIXO, "OA");
    expect(r.ok && r.dados.obras).toEqual([]);
  });

  it("a leitura falha: o trecho carrega mesmo assim, sem barras, e o aviso vai para o log", async () => {
    responder({ data: null, error: { code: "42883", message: "x" } });
    const r = await carregarDadosTrecho(EIXO, "OA");
    expect(r.ok).toBe(true);
    expect(r.ok && r.dados.obras).toEqual([]);
    expect(r.ok && r.dados.terreno).toEqual([{ km: 20, cota: 100 }]);
    expect(warn).toHaveBeenCalled();
  });
});
