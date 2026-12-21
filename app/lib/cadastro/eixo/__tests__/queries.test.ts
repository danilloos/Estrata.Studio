import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn(), eixos: [] as unknown[] }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: m.rpc,
    from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: m.eixos, error: null }) }) }) }),
  }),
}));

import { listarEixos, viradaVigenteEm } from "../queries";

const P = "33333333-3333-3333-3333-333333333333";

beforeEach(() => m.rpc.mockReset());

describe("listarEixos", () => {
  it("eixos em uso primeiro e encerrados no fim, cada grupo na ordem do código", async () => {
    const linha = (codigo: string, vig_fim: string | null) => ({ id: codigo, codigo, vig_fim, eixo_snv: [{ count: 1 }] });
    m.eixos = [linha("A-ANTIGO", "2026-12-15"), linha("B", null), linha("C-ANTIGO", "2026-12-15"), linha("D", null)];
    const r = await listarEixos(P);
    expect(r.ok && r.eixos.map((e) => e.codigo)).toEqual(["B", "D", "A-ANTIGO", "C-ANTIGO"]);
  });
});

describe("viradaVigenteEm", () => {
  it("devolve a data da virada dos últimos 30 dias", async () => {
    m.rpc.mockResolvedValue({ data: [{ id: "v1", virada_em: "2026-12-10T15:00:00+00:00" }], error: null });
    expect(await viradaVigenteEm(P)).toBe("2026-12-10T15:00:00+00:00");
    expect(m.rpc).toHaveBeenCalledWith("eixo_virada_vigente", { p_projeto: P });
  });

  it("sem virada vigente devolve null", async () => {
    m.rpc.mockResolvedValue({ data: [], error: null });
    expect(await viradaVigenteEm(P)).toBeNull();
  });

  it("erro do banco devolve null: o aviso é opcional e não derruba a tela", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "falhou" } });
    expect(await viradaVigenteEm(P)).toBeNull();
  });
});
