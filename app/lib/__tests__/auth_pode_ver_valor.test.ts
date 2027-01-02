import { describe, it, expect, vi, beforeEach } from "vitest";

/** `podeVerValor` espelha `pode_ver_valor_obra(p_obra)` (migration 0271). Erro ou ausência de obra nega. */
const h = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: h.rpc, from: vi.fn(), auth: { getUser: vi.fn() } }),
}));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeVerValor } from "../auth";

beforeEach(() => vi.clearAllMocks());

describe("podeVerValor", () => {
  it("chama pode_ver_valor_obra com a obra e devolve o booleano", async () => {
    h.rpc.mockResolvedValue({ data: true, error: null });
    expect(await podeVerValor("obra-v1")).toBe(true);
    expect(h.rpc).toHaveBeenCalledWith("pode_ver_valor_obra", { p_obra: "obra-v1" });
  });

  it("nega quando a RPC responde falso", async () => {
    h.rpc.mockResolvedValue({ data: false, error: null });
    expect(await podeVerValor("obra-v2")).toBe(false);
  });

  it("nega com erro na RPC e sem obra", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "falha" } });
    expect(await podeVerValor("obra-v3")).toBe(false);
    expect(await podeVerValor("")).toBe(false);
  });
});
