import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250 fatia 3: `podeAbrirLote` e `podeReabrirLote` espelham `pode_abrir_lote(usina)`
 * e `pode_reabrir_lote(usina)` (migration 0136). Botão e action usam as mesmas
 * funções (SEC-5 item 4); erro na RPC nega.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeAbrirLote, podeReabrirLote } from "../auth";

describe("podeAbrirLote / podeReabrirLote", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chamam as funções do banco com a usina", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeAbrirLote("u-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_abrir_lote", { p_usina: "u-1" });
    expect(await podeReabrirLote("u-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_reabrir_lote", { p_usina: "u-1" });
  });

  it("negam quando o banco nega", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeAbrirLote("u-1")).toBe(false);
    expect(await podeReabrirLote("u-1")).toBe(false);
  });

  it("negam em erro da RPC e sem usina (sem consultar)", async () => {
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeAbrirLote("u-1")).toBe(false);
    expect(await podeReabrirLote("u-1")).toBe(false);
    rpcMock.mockClear();
    expect(await podeAbrirLote("")).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
