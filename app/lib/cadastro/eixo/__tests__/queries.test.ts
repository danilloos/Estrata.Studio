import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: m.rpc }) }));

import { viradaVigenteEm } from "../queries";

const P = "33333333-3333-3333-3333-333333333333";

beforeEach(() => m.rpc.mockReset());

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
