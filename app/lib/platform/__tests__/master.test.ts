import { describe, it, expect, vi, beforeEach } from "vitest";
import { concederMasterAction, revogarMasterAction } from "../master";

const rpcMock = vi.fn();
const revalidateMock = vi.fn();
const UID = "22222222-2222-2222-2222-222222222222";

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () => Promise.resolve({ rpc: (...a: unknown[]) => rpcMock(...a) }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: () => Promise.resolve({ id: "u1" }) }));
vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidateMock(...a) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

describe("T-209 conceder/revogar Master Admin", () => {
  beforeEach(() => vi.clearAllMocks());

  it("concede via RPC e revalida a tela", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });
    expect(await concederMasterAction(UID)).toEqual({ ok: true });
    expect(rpcMock).toHaveBeenCalledWith("platform_admin_conceder", { p_user: UID });
    expect(revalidateMock).toHaveBeenCalledWith("/admin/master-admins");
  });

  it.each([
    ["42501", "Sem permissão para esta operação."],
    ["P0001", "Só usuários ativos do cliente de origem podem ser Master Admin."],
  ])("conceder mapeia %s", async (code, msg) => {
    rpcMock.mockResolvedValue({ data: null, error: { code } });
    expect(await concederMasterAction(UID)).toEqual({ ok: false, error: msg });
  });

  it("revogar chama a RPC e mapeia P0001 para 'próprio perfil'", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });
    expect(await revogarMasterAction(UID)).toEqual({ ok: true });
    expect(rpcMock).toHaveBeenCalledWith("platform_admin_revogar", { p_user: UID });
    rpcMock.mockResolvedValue({ data: null, error: { code: "P0001" } });
    expect(await revogarMasterAction(UID)).toEqual({
      ok: false,
      error: "Você não pode revogar o seu próprio perfil.",
    });
  });

  it("erro inesperado vira mensagem genérica", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "XX000" } });
    const r = await concederMasterAction(UID);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Falha ao gravar/);
  });

  it("id inválido não chama o banco", async () => {
    expect((await concederMasterAction("x")).ok).toBe(false);
    expect((await revogarMasterAction("x")).ok).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
