import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * `podeRegistrarAplicacao(obra)` espelha `pode_registrar_aplicacao(obra)` (migration 0187): administrador do cliente,
 * ou owner/admin/gestor/operador/apontador/fiscal_usina da obra. O botão "Registrar aplicação" e a action usam a mesma
 * função; erro na RPC nega. A regra por papel é provada em banco (casos C766 a C772 da suíte de acesso).
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeRegistrarAplicacao } from "../auth";

describe("podeRegistrarAplicacao", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chama a função do banco com a obra", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeRegistrarAplicacao("o-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_registrar_aplicacao", { p_obra: "o-1" });
  });

  it("nega quando o banco nega ou dá erro", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeRegistrarAplicacao("o-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeRegistrarAplicacao("o-1")).toBe(false);
  });
});
