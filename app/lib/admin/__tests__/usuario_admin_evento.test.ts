import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Promover ou rebaixar um administrador do cliente (0191): a action chama SÓ a função atômica do banco
 * (`definir_administrador_cliente`), com a sessão de quem administra; a marca e o evento com o autor nascem na mesma
 * transação, lá dentro (a regra do último administrador ativo e a corrida entre duas chamadas também). Aqui o banco é
 * simulado: a action nunca grava a marca por fora (conexão do dono do banco), só o NOME, e só quando mudou. A regra em si
 * está em banco: casos C830 a C835 e `db/tests/vinculo_concorrencia_test.sh`. Valores falsos de propósito.
 */
const TENANT = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const ALVO_ID = "33333333-3333-3333-3333-333333333333";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  updateNome: vi.fn(),
  ctx: null as null | { userId: string; tenantId: string | null; isTenantAdmin: boolean; isPlatformAdmin: boolean },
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
        // `select("id").eq("is_tenant_admin", true)` sem maybeSingle: lista dos administradores (há outro, "o-outro").
        then: (res: (v: unknown) => unknown) => res({ data: [{ id: ALVO_ID }, { id: "o-outro" }], error: null }),
      };
      return c;
    },
  }),
}));
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      if (tabela !== "app_user") throw new Error(`tabela inesperada ${tabela}`);
      return {
        update: (v: unknown) => ({
          eq: async () => {
            h.updateNome(v);
            return { error: null };
          },
        }),
      };
    },
  }),
}));
vi.mock("@/lib/neon/usuarios", () => ({
  CONVITE_TTL_HORAS: 24,
  RECUPERACAO_TTL_HORAS: 1,
  criarUsuario: vi.fn(),
  definirBloqueio: vi.fn(),
  removerUsuario: vi.fn(),
  emitirTokenSenha: vi.fn(),
  estadosDeAuth: async () => new Map(),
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

import { salvarUsuarioAction } from "../usuario/actions";
import { FRASE_LOGIN_INDISPONIVEL, fraseUltimoAdministrador } from "@/lib/acesso/ultimo_administrador";

beforeEach(() => {
  h.updateNome.mockReset();
  h.rpc.mockReset().mockResolvedValue({ data: [{ mudou: true, tipo: "administrador_promovido", alvo_nome: "Ana" }], error: null });
  h.ctx = { userId: ADMIN_ID, tenantId: TENANT, isTenantAdmin: true, isPlatformAdmin: false };
});

describe("salvarUsuarioAction — administrador do cliente em ato único", () => {
  it("chama só a função atômica com a marca pedida, sem projeto, papel, justificativa nem e-mail", async () => {
    expect(await salvarUsuarioAction(ALVO_ID, { nome: "Ana", is_tenant_admin: true })).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith("definir_administrador_cliente", { p_alvo: ALVO_ID, p_administrador: true });
    expect(JSON.stringify(h.rpc.mock.calls)).not.toMatch(/@|token|justificativa/i);
  });

  it("rebaixar: a mesma função com marca falsa", async () => {
    h.rpc.mockResolvedValue({ data: [{ mudou: true, tipo: "administrador_rebaixado", alvo_nome: "Ana" }], error: null });
    expect(await salvarUsuarioAction(ALVO_ID, { nome: "Ana", is_tenant_admin: false })).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("definir_administrador_cliente", { p_alvo: ALVO_ID, p_administrador: false });
  });

  it("a marca NUNCA é gravada por fora: o que a conexão do dono do banco grava é só o nome, e só quando mudou", async () => {
    await salvarUsuarioAction(ALVO_ID, { nome: "Ana", is_tenant_admin: true });
    expect(h.updateNome).not.toHaveBeenCalled(); // mesmo nome de antes ("Ana")
    await salvarUsuarioAction(ALVO_ID, { nome: "Ana Maria", is_tenant_admin: true });
    expect(h.updateNome).toHaveBeenCalledTimes(1);
    expect(h.updateNome).toHaveBeenCalledWith({ nome: "Ana Maria" });
  });

  it("mudar só o nome: a função recebe a marca atual e responde 'sem mudança'; o nome é gravado", async () => {
    h.rpc.mockResolvedValue({ data: [{ mudou: false, tipo: null, alvo_nome: "Ana" }], error: null });
    expect(await salvarUsuarioAction(ALVO_ID, { nome: "Ana Maria", is_tenant_admin: true })).toEqual({ ok: true });
    expect(h.updateNome).toHaveBeenCalledWith({ nome: "Ana Maria" });
  });

  it("banco recusa por estado (22023, ex.: o cliente ficaria sem administrador ativo): nada muda e o nome NÃO é gravado", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "x" } });
    const r = await salvarUsuarioAction(ALVO_ID, { nome: "Ana Maria", is_tenant_admin: false });
    expect(r).toEqual({ ok: false, error: fraseUltimoAdministrador("rebaixar") });
    expect(r).toMatchObject({ error: expect.stringContaining("Nada foi alterado") });
    expect(JSON.stringify(r)).not.toMatch(/atualize a página/i);
    expect(h.updateNome).not.toHaveBeenCalled();
  });

  it("serviço de login indisponível (55000, 0194): rebaixar é recusado com aviso claro em português; nada muda e o nome NÃO é gravado", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "55000", message: "não foi possível conferir o serviço de login" } });
    const r = await salvarUsuarioAction(ALVO_ID, { nome: "Ana Maria", is_tenant_admin: false });
    expect(r).toEqual({ ok: false, error: FRASE_LOGIN_INDISPONIVEL });
    expect(r).toMatchObject({ error: expect.stringMatching(/serviço de login.*nada foi alterado/i) });
    expect(h.updateNome).not.toHaveBeenCalled();
  });

  it("sem permissão (42501): negado; falha qualquer: erro sem detalhe técnico", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    expect(await salvarUsuarioAction(ALVO_ID, { nome: "Ana", is_tenant_admin: true })).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom interno" } });
    const r = await salvarUsuarioAction(ALVO_ID, { nome: "Ana", is_tenant_admin: true });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("boom");
  });
});
