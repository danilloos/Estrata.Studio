import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Bloquear, liberar e revogar convite deixam registro na trilha (0186), e desde a 0193 SÓ O APLICATIVO grava: a action chama
 * `registrar_evento_acesso_app` pela conexão do dono do banco (`createAdminClient`), com o autor e o cliente que vêm da sessão
 * conferida (`autorizar`), nunca pela sessão do usuário. O banco é simulado: o que se prova é que o registro vem ANTES do
 * efeito, com o tipo certo e sem e-mail nem token; que uma recusa do registro impede o efeito; e que, se o efeito falha
 * DEPOIS do registro, a action grava o segundo evento "não concluído". A regra de quem pode e o conteúdo gravado estão na
 * suíte de acesso (C725–C734, C762–C765, C850–C852). Valores falsos de propósito.
 */

const TENANT = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const ALVO_ID = "33333333-3333-3333-3333-333333333333";

const h = vi.hoisted(() => ({
  ordem: [] as string[],
  ctx: null as null | { userId: string; tenantId: string | null; isTenantAdmin: boolean; isPlatformAdmin: boolean },
  rpc: vi.fn(),
  rpcDaSessao: vi.fn(),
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
    rpc: (...a: unknown[]) => h.rpcDaSessao(...a),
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
    rpc: (...a: unknown[]) => h.rpc(...a),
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
import { FRASE_LOGIN_INDISPONIVEL, fraseUltimoAdministrador } from "@/lib/acesso/ultimo_administrador";

const REGISTRO = "registrar_evento_acesso_app";
const MOTIVO = "Pessoa saiu da empresa";

beforeEach(() => {
  h.ordem.length = 0;
  h.rpcDaSessao.mockReset().mockResolvedValue({ data: null, error: null });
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
  it("bloquear: registra usuario_bloqueado ANTES de bloquear, com o autor e o cliente da SESSÃO", async () => {
    expect(await definirBloqueioUsuarioAction(ALVO_ID, true, MOTIVO)).toEqual({ ok: true });
    expect(h.ordem).toEqual([`rpc:${REGISTRO}:usuario_bloqueado`, "efeito:bloqueio"]);
    expect(h.rpc).toHaveBeenCalledWith(REGISTRO, {
      p_autor: ADMIN_ID,
      p_cliente: TENANT,
      p_alvo: ALVO_ID,
      p_evento: "usuario_bloqueado",
      p_justificativa: MOTIVO,
    });
    expect(JSON.stringify(h.rpc.mock.calls[0][1])).not.toMatch(/ana@cliente|token/i);
  });

  it("o registro NUNCA sai pela sessão do usuário (a função não é executável por authenticated)", async () => {
    await definirBloqueioUsuarioAction(ALVO_ID, true, MOTIVO);
    expect(h.rpcDaSessao).not.toHaveBeenCalled();
  });

  it("liberar: registra usuario_desbloqueado ANTES de liberar", async () => {
    expect(await definirBloqueioUsuarioAction(ALVO_ID, false)).toEqual({ ok: true });
    expect(h.ordem).toEqual([`rpc:${REGISTRO}:usuario_desbloqueado`, "efeito:bloqueio"]);
    expect((h.rpc.mock.calls[0][1] as Record<string, unknown>).p_justificativa).toBeNull();
  });

  it("liberar com motivo (opcional): o motivo vai para a trilha, sem espaços nas pontas", async () => {
    expect(await definirBloqueioUsuarioAction(ALVO_ID, false, "  Voltou das férias  ")).toEqual({ ok: true });
    expect((h.rpc.mock.calls[0][1] as Record<string, unknown>).p_justificativa).toBe("Voltou das férias");
  });

  it("liberar com motivo só de espaços ou longo demais passa como vazio, nunca como erro", async () => {
    expect(await definirBloqueioUsuarioAction(ALVO_ID, false, "   ")).toEqual({ ok: true });
    expect((h.rpc.mock.calls[0][1] as Record<string, unknown>).p_justificativa).toBeNull();
  });

  describe("bloquear sem motivo é recusado no servidor (DECISÃO-222), mesmo com a tela burlada", () => {
    it.each([undefined, "", "   \n\t "])("motivo %j: frase clara, nada registrado, nada bloqueado", async (motivo) => {
      const r = await definirBloqueioUsuarioAction(ALVO_ID, true, motivo as string | undefined);
      expect(r).toEqual({ ok: false, error: "Escreva o motivo do bloqueio (até 500 caracteres)." });
      expect(h.rpc).not.toHaveBeenCalled();
      expect(h.bloqueio).not.toHaveBeenCalled();
    });

    it("motivo com mais de 500 caracteres: recusado com a mesma frase", async () => {
      const r = await definirBloqueioUsuarioAction(ALVO_ID, true, "a".repeat(501));
      expect(r).toEqual({ ok: false, error: "Escreva o motivo do bloqueio (até 500 caracteres)." });
      expect(h.rpc).not.toHaveBeenCalled();
    });

    it("500 caracteres exatos passam", async () => {
      expect(await definirBloqueioUsuarioAction(ALVO_ID, true, "a".repeat(500))).toEqual({ ok: true });
    });

    it("motivo que não é texto (tela burlada): recusado", async () => {
      const r = await definirBloqueioUsuarioAction(ALVO_ID, true, 42 as unknown as string);
      expect(r.ok).toBe(false);
      expect(h.rpc).not.toHaveBeenCalled();
    });
  });

  it("liberar com motivo longo demais: recusado antes de gravar (o banco aceita só 500)", async () => {
    const r = await definirBloqueioUsuarioAction(ALVO_ID, false, "a".repeat(501));
    expect(r.ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("registro recusado pelo banco: o acesso NÃO muda", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await definirBloqueioUsuarioAction(ALVO_ID, true, MOTIVO);
    expect(r.ok).toBe(false);
    expect(h.bloqueio).not.toHaveBeenCalled();
  });

  it("sem cliente na sessão: negado, nada é registrado nem alterado", async () => {
    h.ctx = { userId: ADMIN_ID, tenantId: null, isTenantAdmin: true, isPlatformAdmin: false };
    expect((await definirBloqueioUsuarioAction(ALVO_ID, true, MOTIVO)).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.bloqueio).not.toHaveBeenCalled();
  });

  it("o efeito falha DEPOIS do registro: grava o segundo evento bloqueio_nao_concluido e avisa que nada mudou", async () => {
    h.bloqueio.mockRejectedValue(new Error("serviço de login fora"));
    const r = await definirBloqueioUsuarioAction(ALVO_ID, true, MOTIVO);
    expect(r.ok).toBe(false);
    expect(h.ordem).toEqual([`rpc:${REGISTRO}:usuario_bloqueado`, `rpc:${REGISTRO}:bloqueio_nao_concluido`]);
    expect((h.rpc.mock.calls[1][1] as Record<string, unknown>).p_justificativa).toBeNull();
  });

  it("liberar que falha: grava liberacao_nao_concluida", async () => {
    h.bloqueio.mockRejectedValue(new Error("x"));
    await definirBloqueioUsuarioAction(ALVO_ID, false);
    expect(h.ordem[1]).toBe(`rpc:${REGISTRO}:liberacao_nao_concluida`);
  });

  it("bloquear o último administrador que entra: frase clara, nada bloqueado, evento 'não concluído'", async () => {
    h.bloqueio.mockRejectedValue(Object.assign(new Error("x"), { codigo: "ultimo_admin_que_entra" }));
    const r = await definirBloqueioUsuarioAction(ALVO_ID, true, MOTIVO);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(fraseUltimoAdministrador("bloquear"));
    expect(r.error).toContain("Promova outra pessoa a administrador, ou libere/reenvie o convite de quem já é, antes de bloquear");
    expect(h.ordem[1]).toBe(`rpc:${REGISTRO}:bloqueio_nao_concluido`);
  });

  it("bloquear sem conseguir ler os dados do login (55000): frase do login, nada bloqueado, evento 'não concluído'", async () => {
    h.bloqueio.mockRejectedValue(Object.assign(new Error("x"), { codigo: "login_indisponivel" }));
    const r = await definirBloqueioUsuarioAction(ALVO_ID, true, MOTIVO);
    expect(r).toEqual({ ok: false, error: FRASE_LOGIN_INDISPONIVEL });
    expect(h.ordem[1]).toBe(`rpc:${REGISTRO}:bloqueio_nao_concluido`);
  });

  it("se o segundo registro também falha, a resposta continua sendo a do efeito (sem exceção)", async () => {
    h.bloqueio.mockRejectedValue(new Error("x"));
    h.rpc.mockResolvedValueOnce({ data: [{}], error: null }).mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "y" } });
    const r = await definirBloqueioUsuarioAction(ALVO_ID, true, MOTIVO);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/falha ao alterar o acesso/i);
  });
});

describe("revogarConviteAction — trilha", () => {
  it("registra convite_revogado ANTES de remover a conta, levando o motivo digitado e o autor da sessão", async () => {
    expect(await revogarConviteAction(ALVO_ID, "pessoa errada")).toEqual({ ok: true });
    expect(h.ordem).toEqual([`rpc:${REGISTRO}:convite_revogado`, "efeito:remover"]);
    expect(h.rpc.mock.calls[0][1]).toMatchObject({ p_autor: ADMIN_ID, p_cliente: TENANT, p_justificativa: "pessoa errada" });
    expect(h.rpcDaSessao).not.toHaveBeenCalled();
  });

  it("sem motivo: registra assim mesmo", async () => {
    expect(await revogarConviteAction(ALVO_ID)).toEqual({ ok: true });
    expect(h.ordem[0]).toBe(`rpc:${REGISTRO}:convite_revogado`);
  });

  it("registro recusado: a conta NÃO é removida", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await revogarConviteAction(ALVO_ID, "x");
    expect(r.ok).toBe(false);
    expect(h.remover).not.toHaveBeenCalled();
  });

  it("a conta não foi removida (falha depois do registro): grava convite_nao_revogado", async () => {
    h.remover.mockRejectedValue(new Error("x"));
    const r = await revogarConviteAction(ALVO_ID, "pessoa errada");
    expect(r.ok).toBe(false);
    expect(h.ordem).toEqual([`rpc:${REGISTRO}:convite_revogado`, `rpc:${REGISTRO}:convite_nao_revogado`]);
  });
});
