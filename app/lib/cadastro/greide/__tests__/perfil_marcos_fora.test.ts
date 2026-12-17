import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ rpc: vi.fn() }));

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
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));

import { carregarDadosTrecho } from "../queries";

const EIXO = "44444444-4444-4444-4444-444444444444";

beforeEach(() => h.rpc.mockReset());

describe("carregarDadosTrecho: marcos deixados de fora", () => {
  it("com linhas: devolve só as do trecho pedido, com os nomes da tela", async () => {
    h.rpc.mockResolvedValue({
      data: [
        { trecho_snv: "999BBA0010", km_snv: 20.4, km_marco_usado: 1.2, km_marco_fora: 1.25, cota_m_fora: 150 },
        { trecho_snv: "999BBA0020", km_snv: 0.1, km_marco_usado: 3, km_marco_fora: 3.05, cota_m_fora: 80 },
      ],
      error: null,
    });
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(h.rpc).toHaveBeenCalledWith("cadastro_perfil_marcos_fora", { p_eixo: EIXO });
    expect(r.ok && r.dados.marcosFora).toEqual([{ kmSnv: 20.4, kmMarcoUsado: 1.2, kmMarcoFora: 1.25, cotaFora: 150 }]);
  });

  it("sem linhas: lista vazia", async () => {
    h.rpc.mockResolvedValue({ data: [], error: null });
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(r.ok && r.dados.marcosFora).toEqual([]);
  });

  it("a leitura falha: o trecho carrega mesmo assim, sem aviso", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "x" } });
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(r.ok).toBe(true);
    expect(r.ok && r.dados.marcosFora).toEqual([]);
    expect(r.ok && r.dados.terreno).toEqual([{ km: 20, cota: 100 }]);
  });
});
