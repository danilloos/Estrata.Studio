import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250 fatia 6: `podeConferirDescarga(obra)` espelha `pode_conferir_descarga(obra)` (migration 0143:
 * gestor da obra ou admin — encerra recusa, resolve pendência, cancela descarga). Registrar e indicar o
 * destino da recusada usam `podeApontar(obra)`. Botão e action usam as mesmas funções; erro na RPC nega.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeConferirDescarga } from "../auth";

describe("podeConferirDescarga", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chama a função do banco com a obra", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeConferirDescarga("o-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_conferir_descarga", { p_obra: "o-1" });
  });

  it("nega quando o banco nega ou dá erro", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeConferirDescarga("o-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeConferirDescarga("o-1")).toBe(false);
  });
});
