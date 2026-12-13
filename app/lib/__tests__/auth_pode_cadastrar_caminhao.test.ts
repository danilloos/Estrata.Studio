import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250 fatia 2: `podeCadastrarCaminhao` espelha `pode_cadastrar_caminhao()`
 * (migration 0130): admin do cliente ou owner/admin/gestor/fiscal_usina em
 * algum projeto do cliente. Sem obra ativa no argumento: a função do banco
 * não recebe obra.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeCadastrarCaminhao } from "../auth";

describe("podeCadastrarCaminhao", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chama a função pode_cadastrar_caminhao do banco, sem argumento", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeCadastrarCaminhao()).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_cadastrar_caminhao");
  });

  it("nega quando o banco nega", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeCadastrarCaminhao()).toBe(false);
  });

  it("nega em erro da RPC (negar por padrão)", async () => {
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeCadastrarCaminhao()).toBe(false);
  });
});
