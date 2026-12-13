import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-272 F7 (DECISÃO-109): `podeReabrirPeriodo` = admin do cliente OU gestor da obra, as duas RPCs que a
 * trigger da 0163 usa (`is_tenant_admin`, `user_is_gestor_for_obra`). Botão e action usam a mesma função (SEC-5 item 4).
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeReabrirPeriodo } from "../auth";

function banco(admin: boolean, gestor: boolean) {
  rpcMock.mockImplementation(async (nome: string) => ({
    data: nome === "is_tenant_admin" ? admin : gestor,
    error: null,
  }));
}

describe("podeReabrirPeriodo", () => {
  beforeEach(() => vi.clearAllMocks());

  it("gestor da obra pode; consulta as duas RPCs com a obra", async () => {
    banco(false, true);
    expect(await podeReabrirPeriodo("obra-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("is_tenant_admin");
    expect(rpcMock).toHaveBeenCalledWith("user_is_gestor_for_obra", { p_obra: "obra-1" });
  });

  it("admin do cliente pode", async () => {
    banco(true, false);
    expect(await podeReabrirPeriodo("obra-1")).toBe(true);
  });

  it("operador (nem admin nem gestor) não pode", async () => {
    banco(false, false);
    expect(await podeReabrirPeriodo("obra-1")).toBe(false);
  });

  it("erro em qualquer RPC nega", async () => {
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeReabrirPeriodo("obra-1")).toBe(false);
  });
});
