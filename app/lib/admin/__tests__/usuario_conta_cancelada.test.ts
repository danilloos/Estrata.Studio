import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * SPECS-Pavicycle.studio.md §Conta-Cancelamento: o admin do tenant não age
 * sobre conta cancelada (`app_user.cancelada_em` preenchido). Revogar apagaria
 * o `app_user` e levaria em cascata tarefas/comentários que a minimização
 * mandou preservar; bloquear/reenviar/salvar não fazem sentido numa conta
 * anonimizada. O alvo cancelado responde igual a "inexistente" (NEGADO).
 */

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const ALVO_ID = "33333333-3333-3333-3333-333333333333";

let canceladaEm: string | null = "2026-10-10T10:00:00Z";

const m = vi.hoisted(() => ({
  removerUsuario: vi.fn(),
  definirBloqueio: vi.fn(),
  emitirTokenSenha: vi.fn(),
  notificarConvite: vi.fn(),
}));

/** Linha de app_user: o admin logado (autorizar) ou o alvo (filtrado por id). */
function linha(filtros: Record<string, unknown>) {
  if (filtros.id === ALVO_ID) {
    return { id: ALVO_ID, tenant_id: TENANT_ID, cancelada_em: canceladaEm };
  }
  return { is_tenant_admin: true };
}

function chain(resolve: (filtros: Record<string, unknown>) => unknown) {
  const filtros: Record<string, unknown> = {};
  const c = {
    eq: (col: string, val: unknown) => {
      filtros[col] = val;
      return c;
    },
    is: () => c,
    maybeSingle: () => Promise.resolve({ data: resolve(filtros), error: null }),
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
          if (table === "app_user") return chain(linha);
          if (table === "tenant") return chain(() => ({ id: TENANT_ID, nome: "Cliente X" }));
          throw new Error(`tabela inesperada: ${table}`);
        },
      }),
    }),
}));
vi.mock("@/lib/supabase-admin", () => ({
  // 0193: o registro na trilha sai pela conexão do dono do banco (antes pela sessão do usuário).
  createAdminClient: () => ({
    rpc: async () => ({ data: [{ alvo_nome: "Ana", alvo_email: "ana@cliente.test" }], error: null }),
    from: () => ({ select: () => chain(linha) }),
  }),
}));
vi.mock("@/lib/neon/usuarios", () => ({
  CONVITE_TTL_HORAS: 24,
  criarUsuario: vi.fn(),
  emitirTokenSenha: m.emitirTokenSenha,
  definirBloqueio: m.definirBloqueio,
  removerUsuario: m.removerUsuario,
  estadosDeAuth: async (ids: string[]) =>
    new Map([
      [ids[0], { email: "x@cliente.com", convitePendente: true, bloqueado: false, ultimoAcesso: null, conviteEnviadoEm: null }],
    ]),
}));
vi.mock("@/lib/notifications/templates", () => ({
  notificarConvite: m.notificarConvite,
  notificarAcessoCancelado: vi.fn(),
  notificarObraAtribuida: vi.fn(),
  notificarPerfilAlterado: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import {
  definirBloqueioUsuarioAction,
  reenviarConviteAction,
  revogarConviteAction,
} from "../usuario/actions";

const NEGADO = { ok: false, error: "Sem permissão para esta operação." };

beforeEach(() => {
  vi.clearAllMocks();
  canceladaEm = "2026-10-10T10:00:00Z";
  m.removerUsuario.mockResolvedValue(undefined);
  m.definirBloqueio.mockResolvedValue(undefined);
  m.emitirTokenSenha.mockResolvedValue("tok");
});

describe("admin x conta cancelada (§Conta-Cancelamento)", () => {
  it("revogarConviteAction: recusa e NÃO remove a conta (cascade apagaria tarefas)", async () => {
    expect(await revogarConviteAction(ALVO_ID, "motivo")).toEqual(NEGADO);
    expect(m.removerUsuario).not.toHaveBeenCalled();
  });

  it("reenviarConviteAction: recusa e não gera link", async () => {
    expect(await reenviarConviteAction(ALVO_ID)).toEqual(NEGADO);
    expect(m.emitirTokenSenha).not.toHaveBeenCalled();
    expect(m.notificarConvite).not.toHaveBeenCalled();
  });

  it("definirBloqueioUsuarioAction: recusa e não toca o Auth", async () => {
    expect(await definirBloqueioUsuarioAction(ALVO_ID, false)).toEqual(NEGADO);
    expect(m.definirBloqueio).not.toHaveBeenCalled();
  });

  it("conta ativa (cancelada_em nulo): segue como antes", async () => {
    canceladaEm = null;
    expect(await definirBloqueioUsuarioAction(ALVO_ID, true, "Motivo de teste")).toEqual({ ok: true });
    expect(m.definirBloqueio).toHaveBeenCalledWith(ALVO_ID, true);
  });
});
