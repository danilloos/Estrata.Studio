import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-168 C4 — reenviar e revogar convite pendente (§T-168-Convites).
 * Alvo validado por `app_user.tenant_id` contra o tenant efetivo, e só conta
 * pendente (nunca definiu senha nem entrou — Neon Auth, §Migracao-Neon) é tocada.
 * `getUserByIdMock` segue como fonte única do "alvo" e alimenta os dois mocks.
 */

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const OUTRO_TENANT = "99999999-9999-9999-9999-999999999999";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const ALVO_ID = "33333333-3333-3333-3333-333333333333";

let isTenantAdmin = true;

function chain(resolve: () => unknown) {
  const c = {
    eq: () => c,
    maybeSingle: () => Promise.resolve({ data: resolve(), error: null }),
  };
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user: { id: ADMIN_ID } } }) },
      rpc: () => Promise.resolve({ data: false, error: null }),
      from: (table: string) => ({
        select: () => {
          if (table === "app_user") return chain(() => ({ is_tenant_admin: isTenantAdmin }));
          if (table === "tenant") return chain(() => ({ id: TENANT_ID, nome: "Cliente X" }));
          throw new Error(`tabela inesperada: ${table}`);
        },
      }),
    }),
}));

const getUserByIdMock = vi.fn();
const generateLinkMock = vi.fn();
const deleteUserMock = vi.fn();

type Alvo = { data: { user: null | { email: string; app_metadata: { tenant_id: string }; email_confirmed_at: string | null } } };

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    // 0193: o registro na trilha sai pela conexão do dono do banco (antes pela sessão do usuário).
    rpc: async () => ({ data: [{ alvo_nome: "Ana", alvo_email: "ana@cliente.test" }], error: null }),
    from: () => ({
      select: () => {
        const c = {
          eq: () => c,
          maybeSingle: async () => {
            const r = (await getUserByIdMock(ALVO_ID)) as Alvo;
            return { data: r.data.user ? { tenant_id: r.data.user.app_metadata.tenant_id } : null, error: null };
          },
        };
        return c;
      },
    }),
  }),
}));

vi.mock("@/lib/neon/usuarios", () => ({
  CONVITE_TTL_HORAS: 24,
  criarUsuario: vi.fn(),
  definirBloqueio: vi.fn(),
  emitirTokenSenha: (...a: unknown[]) => generateLinkMock(...a),
  removerUsuario: (...a: unknown[]) => deleteUserMock(...a),
  estadosDeAuth: async (ids: string[]) => {
    getUserByIdMock(ids[0]);
    const r = (await getUserByIdMock.mock.results.at(-1)!.value) as Alvo;
    const u = r.data.user;
    return new Map(
      u ? [[ids[0], { email: u.email, convitePendente: !u.email_confirmed_at, bloqueado: false, ultimoAcesso: null, conviteEnviadoEm: null }]] : []
    );
  },
}));

const notificarConviteMock = vi.fn();
vi.mock("@/lib/notifications/templates", () => ({
  notificarConvite: (...args: unknown[]) => notificarConviteMock(...args),
  notificarAcessoCancelado: vi.fn(),
  notificarObraAtribuida: vi.fn(),
  notificarPerfilAlterado: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => revalidatePathMock(p) }));

import { reenviarConviteAction, revogarConviteAction } from "../usuario/actions";

function alvo(over: { tenantId?: string; confirmado?: boolean } = {}) {
  return {
    data: {
      user: {
        id: ALVO_ID,
        email: "pendente@cliente.com",
        app_metadata: { tenant_id: over.tenantId ?? TENANT_ID },
        email_confirmed_at: over.confirmado ? "2026-10-01T10:00:00Z" : null,
      },
    },
    error: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  isTenantAdmin = true;
  getUserByIdMock.mockResolvedValue(alvo());
  generateLinkMock.mockResolvedValue("novo");
  deleteUserMock.mockResolvedValue(undefined);
  notificarConviteMock.mockResolvedValue(true);
});

describe("reenviarConviteAction (T-168 C4)", () => {
  it("convite pendente do mesmo tenant → gera link novo e envia pelo notificarConvite", async () => {
    const result = await reenviarConviteAction(ALVO_ID);

    expect(result).toEqual({ ok: true });
    expect(getUserByIdMock).toHaveBeenCalledWith(ALVO_ID);
    expect(generateLinkMock).toHaveBeenCalledWith(ALVO_ID, 24);
    expect(notificarConviteMock).toHaveBeenCalledWith({
      email: "pendente@cliente.com",
      tenantNome: "Cliente X",
      actionLink: expect.stringMatching(/\/convite\?token=novo$/),
    });
    expect(revalidatePathMock).toHaveBeenCalledWith("/admin/usuarios");
  });

  it("e-mail NÃO enviado → ok com emailEnviado=false e o link para copiar", async () => {
    notificarConviteMock.mockResolvedValue(false);

    const result = await reenviarConviteAction(ALVO_ID);

    expect(result).toEqual({
      ok: true,
      emailEnviado: false,
      conviteLink: expect.stringMatching(/\/convite\?token=novo$/),
    });
  });

  it("usuário que já ativou a conta → erro claro, sem gerar link", async () => {
    getUserByIdMock.mockResolvedValue(alvo({ confirmado: true }));

    const result = await reenviarConviteAction(ALVO_ID);

    expect(result).toEqual({ ok: false, error: "Este usuário já ativou a conta." });
    expect(generateLinkMock).not.toHaveBeenCalled();
    expect(notificarConviteMock).not.toHaveBeenCalled();
  });

  it("alvo de outro tenant → NEGADO sem gerar link", async () => {
    getUserByIdMock.mockResolvedValue(alvo({ tenantId: OUTRO_TENANT }));

    const result = await reenviarConviteAction(ALVO_ID);

    expect(result).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(generateLinkMock).not.toHaveBeenCalled();
  });

  it("alvo inexistente → NEGADO (não revela existência)", async () => {
    getUserByIdMock.mockResolvedValue({ data: { user: null } });

    const result = await reenviarConviteAction(ALVO_ID);

    expect(result).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(generateLinkMock).not.toHaveBeenCalled();
  });

  it("sem permissão de admin → NEGADO sem consultar o alvo", async () => {
    isTenantAdmin = false;

    const result = await reenviarConviteAction(ALVO_ID);

    expect(result).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(getUserByIdMock).not.toHaveBeenCalled();
    expect(generateLinkMock).not.toHaveBeenCalled();
  });

  it("userId inválido → erro sem chamar o GoTrue", async () => {
    const result = await reenviarConviteAction("nao-e-uuid");

    expect(result).toEqual({ ok: false, error: "Usuário inválido." });
    expect(getUserByIdMock).not.toHaveBeenCalled();
    expect(generateLinkMock).not.toHaveBeenCalled();
  });

  it("falha do generateLink → erro, sem e-mail", async () => {
    generateLinkMock.mockRejectedValue(new Error("db"));

    const result = await reenviarConviteAction(ALVO_ID);

    expect(result.ok).toBe(false);
    expect(notificarConviteMock).not.toHaveBeenCalled();
  });
});

describe("revogarConviteAction (T-168 C4)", () => {
  it("convite pendente do mesmo tenant → apaga a conta", async () => {
    const result = await revogarConviteAction(ALVO_ID);

    expect(result).toEqual({ ok: true });
    expect(deleteUserMock).toHaveBeenCalledWith(ALVO_ID);
    expect(revalidatePathMock).toHaveBeenCalledWith("/admin/usuarios");
  });

  it("registra no log quem revogou, o alvo e a justificativa do ConfirmDialog", async () => {
    const { logger } = await import("@/lib/logger");

    await revogarConviteAction(ALVO_ID, "E-mail digitado errado");

    expect(logger.info).toHaveBeenCalledWith(
      { autor: ADMIN_ID, alvo: ALVO_ID, motivo: "E-mail digitado errado" },
      "[admin.revogarConviteAction]"
    );
  });

  it("usuário que já ativou a conta → erro, deleteUser NÃO é chamado", async () => {
    getUserByIdMock.mockResolvedValue(alvo({ confirmado: true }));

    const result = await revogarConviteAction(ALVO_ID);

    expect(result).toEqual({ ok: false, error: "Este usuário já ativou a conta." });
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it("alvo de outro tenant → NEGADO sem apagar", async () => {
    getUserByIdMock.mockResolvedValue(alvo({ tenantId: OUTRO_TENANT }));

    const result = await revogarConviteAction(ALVO_ID);

    expect(result).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it("sem permissão de admin → NEGADO sem apagar", async () => {
    isTenantAdmin = false;

    const result = await revogarConviteAction(ALVO_ID);

    expect(result).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it("userId inválido → erro sem chamar o GoTrue", async () => {
    const result = await revogarConviteAction("1; drop table app_user");

    expect(result).toEqual({ ok: false, error: "Usuário inválido." });
    expect(getUserByIdMock).not.toHaveBeenCalled();
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it("falha ao remover a conta → erro pt-BR", async () => {
    deleteUserMock.mockRejectedValue(new Error("boom"));

    const result = await revogarConviteAction(ALVO_ID);

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/revogar/i);
  });
});
