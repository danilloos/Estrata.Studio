import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Bloquear, liberar e revogar convite deixam registro na trilha (0186). O banco é simulado: o que se prova é que o
 * registro (`registrar_evento_acesso`) vem ANTES do efeito, com o tipo certo e sem e-mail nem token, e que uma
 * recusa do registro impede o efeito. A regra de quem pode e o conteúdo gravado estão na suíte de acesso (C762–C765).
 * Valores falsos de propósito.
 */

const TENANT = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const ALVO_ID = "33333333-3333-3333-3333-333333333333";

const h = vi.hoisted(() => ({
  ordem: [] as string[],
  ctx: null as null | { userId: string; tenantId: string | null; isTenantAdmin: boolean; isPlatformAdmin: boolean },
  rpc: vi.fn(),
  bloqueio: vi.fn(),
  remover: vi.fn(),
  estado: null as null | { email: string; convitePendente: boolean },
}));

vi.mock("@/lib/auth", () => ({
  autorizar: async () => h.ctx,
  podeAdministrar: (c: { isTenantAdmin: boolean; isPlatformAdmin: boolean } | null) =>
    Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: (...a: unknown[]) => h.rpc(...a),
    from: () => {
      const c = {
        select: () => c,
        eq: () => c,
        maybeSingle: async () => ({ data: { id: ALVO_ID, cancelada_em: null, nome: "Ana", email: "ana@cliente.test" }, error: null }),
      };
      return c;
    },
  }),
}));
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const c = {
        select: () => c,
        eq: () => c,
        maybeSingle: async () => ({ data: { tenant_id: TENANT, cancelada_em: null }, error: null }),
      };
      return c;
    },
  }),
}));
vi.mock("@/lib/neon/usuarios", () => ({
  CONVITE_TTL_HORAS: 24,
  RECUPERACAO_TTL_HORAS: 1,
  criarUsuario: vi.fn(),
  definirBloqueio: (...a: unknown[]) => h.bloqueio(...a),
  removerUsuario: (...a: unknown[]) => h.remover(...a),
  emitirTokenSenha: vi.fn(),
  estadosDeAuth: async (ids: string[]) => new Map(h.estado ? [[ids[0], h.estado]] : []),
}));
vi.mock("@/lib/notifications/templates", () => ({
  notificarConvite: vi.fn(),
  notificarAcessoCancelado: vi.fn(),
  notificarObraAtribuida: vi.fn(),
  notificarPerfilAlterado: vi.fn(),
  notificarLinkSenhaGerado: vi.fn(),
}));
vi.mock("@/lib/app-url", () => ({ urlDaAplicacao: () => "https://app.exemplo.test" }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { definirBloqueioUsuarioAction, revogarConviteAction } from "../usuario/actions";

beforeEach(() => {
  h.ordem.length = 0;
  h.rpc.mockReset().mockImplementation(async (nome: string, args: Record<string, unknown>) => {
    h.ordem.push(`rpc:${nome}:${String(args.p_evento)}`);
    return { data: [{ alvo_nome: "Ana", alvo_email: "ana@cliente.test" }], error: null };
  });
  h.bloqueio.mockReset().mockImplementation(async () => void h.ordem.push("efeito:bloqueio"));
  h.remover.mockReset().mockImplementation(async () => void h.ordem.push("efeito:remover"));
  h.ctx = { userId: ADMIN_ID, tenantId: TENANT, isTenantAdmin: true, isPlatformAdmin: false };
  h.estado = { email: "ana@cliente.test", convitePendente: true };
});

describe("definirBloqueioUsuarioAction — trilha", () => {
  it("bloquear: registra usuario_bloqueado ANTES de bloquear, só com o alvo e o tipo", async () => {
    expect(await definirBloqueioUsuarioAction(ALVO_ID, true)).toEqual({ ok: true });
    expect(h.ordem).toEqual(["rpc:registrar_evento_acesso:usuario_bloqueado", "efeito:bloqueio"]);
    const args = h.rpc.mock.calls[0][1] as Record<string, unknown>;
    expect(args.p_alvo).toBe(ALVO_ID);
    expect(JSON.stringify(args)).not.toMatch(/ana@cliente|token/i);
  });

  it("liberar: registra usuario_desbloqueado ANTES de liberar", async () => {
    expect(await definirBloqueioUsuarioAction(ALVO_ID, false)).toEqual({ ok: true });
    expect(h.ordem).toEqual(["rpc:registrar_evento_acesso:usuario_desbloqueado", "efeito:bloqueio"]);
  });

  it("registro recusado pelo banco: o acesso NÃO muda", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await definirBloqueioUsuarioAction(ALVO_ID, true);
    expect(r.ok).toBe(false);
    expect(h.bloqueio).not.toHaveBeenCalled();
  });
});

describe("revogarConviteAction — trilha", () => {
  it("registra convite_revogado ANTES de remover a conta, levando o motivo digitado", async () => {
    expect(await revogarConviteAction(ALVO_ID, "pessoa errada")).toEqual({ ok: true });
    expect(h.ordem).toEqual(["rpc:registrar_evento_acesso:convite_revogado", "efeito:remover"]);
    expect((h.rpc.mock.calls[0][1] as Record<string, unknown>).p_justificativa).toBe("pessoa errada");
  });

  it("sem motivo: registra assim mesmo", async () => {
    expect(await revogarConviteAction(ALVO_ID)).toEqual({ ok: true });
    expect(h.ordem[0]).toBe("rpc:registrar_evento_acesso:convite_revogado");
  });

  it("registro recusado: a conta NÃO é removida", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await revogarConviteAction(ALVO_ID, "x");
    expect(r.ok).toBe(false);
    expect(h.remover).not.toHaveBeenCalled();
  });
});
