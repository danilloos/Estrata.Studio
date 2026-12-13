import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-272 F3 (DECISÃO-112): `podeAprovarDosagem` espelha `pode_aprovar_dosagem()` (migration 0161):
 * só o admin do cliente. Botão e action usam a mesma função (SEC-5 item 4).
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeAprovarDosagem } from "../auth";

describe("podeAprovarDosagem", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chama a função do banco, sem argumento", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeAprovarDosagem()).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_aprovar_dosagem");
  });

  it("nega quando o banco nega", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeAprovarDosagem()).toBe(false);
  });

  it("nega em erro da RPC", async () => {
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeAprovarDosagem()).toBe(false);
  });
});
