import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Promover ou rebaixar um administrador do cliente deixa um registro COM O AUTOR (0191), pela função
 * `registrar_evento_acesso`, ANTES de a marca mudar: se o registro falhar, a marca não muda. Só a mudança da marca gera
 * evento (salvar o mesmo estado ou mudar só o nome não). O banco é simulado; a conferência do estado, o "último
 * administrador ativo" e a leitura da trilha estão em banco (casos C830 a C835 da suíte de acesso). Valores falsos.
 */
const TENANT = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const ALVO_ID = "33333333-3333-3333-3333-333333333333";

const h = vi.hoisted(() => ({
  ordem: [] as string[],
  ehAdminHoje: false,
  update: vi.fn(),
  rpc: vi.fn(),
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
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { is_tenant_admin: h.ehAdminHoje }, error: null }) }) }),
        update: (v: unknown) => ({
          eq: async () => {
            h.ordem.push("efeito:update");
            h.update(v);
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

beforeEach(() => {
  h.ordem.length = 0;
  h.ehAdminHoje = false;
  h.update.mockReset();
  h.rpc.mockReset().mockImplementation(async (nome: string, args: Record<string, unknown>) => {
    h.ordem.push(`rpc:${nome}:${String(args.p_evento)}`);
    return { data: [{ alvo_nome: "Ana", alvo_email: "ana@cliente.test" }], error: null };
  });
  h.ctx = { userId: ADMIN_ID, tenantId: TENANT, isTenantAdmin: true, isPlatformAdmin: false };
});

describe("salvarUsuarioAction — administrador do cliente com autor", () => {
  it("promover: registra administrador_promovido ANTES de mudar a marca, sem projeto, papel nem e-mail", async () => {
    h.ehAdminHoje = false;
    expect(await salvarUsuarioAction(ALVO_ID, { nome: "Ana", is_tenant_admin: true })).toEqual({ ok: true });
    expect(h.ordem).toEqual(["rpc:registrar_evento_acesso:administrador_promovido", "efeito:update"]);
    const args = h.rpc.mock.calls[0][1] as Record<string, unknown>;
    expect(args).toMatchObject({ p_alvo: ALVO_ID, p_evento: "administrador_promovido" });
    for (const k of ["p_projeto", "p_papel", "p_papel_antes"]) expect(args).not.toHaveProperty(k);
    expect(JSON.stringify(args)).not.toMatch(/@|token/i);
    expect(h.update).toHaveBeenCalledWith({ nome: "Ana", is_tenant_admin: true });
  });

  it("rebaixar: registra administrador_rebaixado ANTES de mudar a marca", async () => {
    h.ehAdminHoje = true;
    expect(await salvarUsuarioAction(ALVO_ID, { nome: "Ana", is_tenant_admin: false })).toEqual({ ok: true });
    expect(h.ordem).toEqual(["rpc:registrar_evento_acesso:administrador_rebaixado", "efeito:update"]);
  });

  it("salvar sem mudar a marca (administrador continua, ou comum continua): sem evento, mas o nome é gravado", async () => {
    h.ehAdminHoje = true;
    expect(await salvarUsuarioAction(ALVO_ID, { nome: "Ana Maria", is_tenant_admin: true })).toEqual({ ok: true });
    h.ehAdminHoje = false;
    expect(await salvarUsuarioAction(ALVO_ID, { nome: "Ana Maria", is_tenant_admin: false })).toEqual({ ok: true });
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.update).toHaveBeenCalledTimes(2);
  });

  it("registro recusado pelo banco: a marca NÃO muda", async () => {
    h.ehAdminHoje = false;
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await salvarUsuarioAction(ALVO_ID, { nome: "Ana", is_tenant_admin: true });
    expect(r.ok).toBe(false);
    expect(h.update).not.toHaveBeenCalled();
  });

  it("estado que não confere (22023) ou falha do registro: a marca NÃO muda e a frase diz que nada foi alterado", async () => {
    for (const code of ["22023", "XX000"]) {
      h.ehAdminHoje = true;
      h.rpc.mockResolvedValue({ data: null, error: { code, message: "x" } });
      const r = await salvarUsuarioAction(ALVO_ID, { nome: "Ana", is_tenant_admin: false });
      expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Nada foi alterado") });
    }
    expect(h.update).not.toHaveBeenCalled();
  });
});
