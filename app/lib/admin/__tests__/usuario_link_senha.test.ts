import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Link de nova senha gerado pelo administrador (0181). Aqui o banco é simulado: o que se prova é a ORDEM (registro
 * antes do token), as recusas ANTES de qualquer escrita, o que sai na resposta e o que NUNCA chega ao log.
 * O comportamento real (autor, cliente, tokens antigos apagados, sessões intactas) está em
 * `usuario_link_senha_banco.test.ts`; a regra de quem pode, na suíte de acesso (C725–C734).
 * Valores falsos de propósito: nenhum token ou link real.
 */

const TENANT = "11111111-1111-1111-1111-111111111111";
const OUTRO_TENANT = "99999999-9999-9999-9999-999999999999";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const ALVO_ID = "33333333-3333-3333-3333-333333333333";
const TOKEN = "TOKEN-FALSO-PARA-TESTE";

const h = vi.hoisted(() => ({
  ctx: null as null | { userId: string; tenantId: string | null; isTenantAdmin: boolean; isPlatformAdmin: boolean },
  appUser: null as null | { tenant_id: string; cancelada_em: string | null },
  estado: null as null | { email: string; convitePendente: boolean },
  rpc: vi.fn(),
  emitir: vi.fn(),
  aviso: vi.fn(),
  logs: [] as unknown[][],
}));

vi.mock("@/lib/auth", () => ({
  autorizar: async () => h.ctx,
  podeAdministrar: (c: { isTenantAdmin: boolean; isPlatformAdmin: boolean } | null) =>
    Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));
// 0193: o registro NÃO sai pela sessão do usuário; se a action tentar, o teste quebra.
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: () => {
      throw new Error("registro pela sessão do usuário");
    },
  }),
}));
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    rpc: (...a: unknown[]) => h.rpc(...a),
    from: () => ({
      select: () => {
        const c = { eq: () => c, maybeSingle: async () => ({ data: h.appUser, error: null }) };
        return c;
      },
    }),
  }),
}));
vi.mock("@/lib/neon/usuarios", () => ({
  CONVITE_TTL_HORAS: 24,
  RECUPERACAO_TTL_HORAS: 1,
  criarUsuario: vi.fn(),
  definirBloqueio: vi.fn(),
  removerUsuario: vi.fn(),
  emitirTokenSenha: (...a: unknown[]) => h.emitir(...a),
  estadosDeAuth: async (ids: string[]) => new Map(h.estado ? [[ids[0], h.estado]] : []),
}));
vi.mock("@/lib/notifications/templates", () => ({
  notificarConvite: vi.fn(),
  notificarAcessoCancelado: vi.fn(),
  notificarObraAtribuida: vi.fn(),
  notificarPerfilAlterado: vi.fn(),
  notificarLinkSenhaGerado: (...a: unknown[]) => h.aviso(...a),
}));
vi.mock("@/lib/app-url", () => ({ urlDaAplicacao: () => "https://app.exemplo.test" }));
vi.mock("@/lib/logger", () => {
  const reg = (...a: unknown[]) => void h.logs.push(a);
  return { logger: { error: reg, warn: reg, info: reg, debug: reg } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { gerarLinkSenhaUsuarioAction } from "../usuario/actions";

const PEDIDO = "celular do operador sem e-mail";

beforeEach(() => {
  h.rpc.mockReset().mockResolvedValue({ data: [{ alvo_nome: "Ana", alvo_email: "ana@cliente.test" }], error: null });
  h.emitir.mockReset().mockResolvedValue(TOKEN);
  h.aviso.mockReset().mockResolvedValue(true);
  h.logs.length = 0;
  h.ctx = { userId: ADMIN_ID, tenantId: TENANT, isTenantAdmin: true, isPlatformAdmin: false };
  h.appUser = { tenant_id: TENANT, cancelada_em: null };
  h.estado = { email: "ana@cliente.test", convitePendente: false };
});

const nadaEscrito = () => {
  expect(h.rpc).not.toHaveBeenCalled();
  expect(h.emitir).not.toHaveBeenCalled();
  expect(h.aviso).not.toHaveBeenCalled();
};

describe("gerarLinkSenhaUsuarioAction — recusas antes de qualquer escrita", () => {
  it("quem não administra: negado", async () => {
    h.ctx = { userId: ADMIN_ID, tenantId: TENANT, isTenantAdmin: false, isPlatformAdmin: false };
    expect(await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO)).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    nadaEscrito();
  });

  it("sem sessão: negado", async () => {
    h.ctx = null;
    expect((await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO)).ok).toBe(false);
    nadaEscrito();
  });

  it("usuário de outro cliente: negado, sem dizer que existe", async () => {
    h.appUser = { tenant_id: OUTRO_TENANT, cancelada_em: null };
    expect(await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO)).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    nadaEscrito();
  });

  it("conta cancelada: negado", async () => {
    h.appUser = { tenant_id: TENANT, cancelada_em: "2026-12-01T00:00:00Z" };
    expect((await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO)).ok).toBe(false);
    nadaEscrito();
  });

  it("usuário que não existe: negado", async () => {
    h.appUser = null;
    expect((await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO)).ok).toBe(false);
    nadaEscrito();
  });

  it("a própria conta: recusa e indica o caminho certo", async () => {
    const r = await gerarLinkSenhaUsuarioAction(ADMIN_ID, PEDIDO);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/esqueci a senha|perfil/i);
    nadaEscrito();
  });

  it("convite pendente: recusa e manda reenviar o convite", async () => {
    h.estado = { email: "ana@cliente.test", convitePendente: true };
    const r = await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/reenvie o convite/i);
    nadaEscrito();
  });

  it("identificador inválido e justificativa vazia ou longa demais: recusa", async () => {
    expect((await gerarLinkSenhaUsuarioAction("nao-e-uuid", PEDIDO)).ok).toBe(false);
    expect((await gerarLinkSenhaUsuarioAction(ALVO_ID, "   ")).ok).toBe(false);
    expect((await gerarLinkSenhaUsuarioAction(ALVO_ID, "x".repeat(501))).ok).toBe(false);
    nadaEscrito();
  });
});

describe("gerarLinkSenhaUsuarioAction — o banco recusa (autorização por dentro)", () => {
  it("alvo administrador da plataforma (42501): negado, nenhum token, nenhum aviso", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "usuário não encontrado neste cliente" } });
    expect(await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO)).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.emitir).not.toHaveBeenCalled();
    expect(h.aviso).not.toHaveBeenCalled();
  });

  it("falha qualquer do registro: erro claro, nenhum token", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "falha interna" } });
    const r = await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/nada foi gerado/i);
    expect(h.emitir).not.toHaveBeenCalled();
  });
});

describe("gerarLinkSenhaUsuarioAction — sucesso", () => {
  it("registra PRIMEIRO (alvo, tipo fixo, justificativa) e só depois emite o token de 1 hora", async () => {
    const r = await gerarLinkSenhaUsuarioAction(ALVO_ID, `  ${PEDIDO}  `);
    expect(h.rpc).toHaveBeenCalledWith("registrar_evento_acesso_app", {
      p_autor: ADMIN_ID,
      p_cliente: TENANT,
      p_alvo: ALVO_ID,
      p_evento: "link_senha_gerado",
      p_justificativa: PEDIDO,
    });
    expect(h.emitir).toHaveBeenCalledWith(ALVO_ID, 1);
    expect(h.rpc.mock.invocationCallOrder[0]).toBeLessThan(h.emitir.mock.invocationCallOrder[0]);
    expect(r).toEqual({ ok: true, link: `https://app.exemplo.test/recuperar-senha/nova?token=${TOKEN}` });
  });

  it("avisa o usuário-alvo por e-mail, SEM o link", async () => {
    await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO);
    expect(h.aviso).toHaveBeenCalledTimes(1);
    const arg = h.aviso.mock.calls[0][0];
    expect(arg.email).toBe("ana@cliente.test");
    expect(JSON.stringify(arg)).not.toContain(TOKEN);
    expect(JSON.stringify(arg)).not.toMatch(/https?:/);
  });

  it("e-mail que não sai não impede a geração: link devolvido e falha no log (só os ids)", async () => {
    h.aviso.mockResolvedValue(false);
    const r = await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO);
    expect(r.ok).toBe(true);
    expect(r.link).toContain(TOKEN);
    const avisos = h.logs.filter((l) => /aviso/i.test(String(l[1])));
    expect(avisos.length).toBe(1);
    expect(avisos[0][0]).toEqual({ autor: ADMIN_ID, alvo: ALVO_ID });
  });

  it("o log nunca contém o link, o token nem a justificativa; só os ids", async () => {
    await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO);
    const tudo = JSON.stringify(h.logs);
    expect(tudo).not.toContain(TOKEN);
    expect(tudo).not.toContain("recuperar-senha");
    expect(tudo).not.toContain(PEDIDO);
    expect(h.logs.some((l) => JSON.stringify(l[0]) === JSON.stringify({ autor: ADMIN_ID, alvo: ALVO_ID }))).toBe(true);
  });

  it("aceita o retorno do registro como objeto (e não só lista)", async () => {
    h.rpc.mockResolvedValue({ data: { alvo_nome: "Ana", alvo_email: "ana@cliente.test" }, error: null });
    expect((await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO)).ok).toBe(true);
  });
});

describe("gerarLinkSenhaUsuarioAction — falha ao emitir o token depois do registro", () => {
  it("o registro fica e a action grava o segundo evento link_senha_nao_gerado (sem justificativa)", async () => {
    h.emitir.mockRejectedValue(new Error("x"));
    await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO);
    expect(h.rpc).toHaveBeenCalledTimes(2);
    expect(h.rpc.mock.calls[1][1]).toEqual({
      p_autor: ADMIN_ID,
      p_cliente: TENANT,
      p_alvo: ALVO_ID,
      p_evento: "link_senha_nao_gerado",
      p_justificativa: null,
    });
  });

  it("o registro fica (é verdade que tentou); o erro é claro e não vaza token, link nem a mensagem do banco", async () => {
    h.emitir.mockRejectedValue(Object.assign(new Error(`falha no insert do ${TOKEN}`), { code: "XX000", query: TOKEN }));
    const r = await gerarLinkSenhaUsuarioAction(ALVO_ID, PEDIDO);
    expect(h.rpc).toHaveBeenCalledTimes(2);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/registrado/i);
    expect(r.link).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain(TOKEN);
    expect(JSON.stringify(h.logs)).not.toContain(TOKEN);
    expect(h.aviso).not.toHaveBeenCalled();
  });
});
