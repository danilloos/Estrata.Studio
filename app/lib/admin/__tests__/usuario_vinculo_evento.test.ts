import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Incluir, mudar o papel e retirar alguém de um projeto deixam um registro COM O AUTOR (0190), pela função
 * `registrar_evento_acesso`, ANTES do efeito: se o registro falhar, o vínculo não muda. O banco é simulado: aqui se prova
 * o tipo certo (conforme o vínculo atual), a ordem e que nada de e-mail ou token vai no pedido. A conferência do estado e
 * a leitura da trilha estão em banco (casos C820 a C826 da suíte de acesso). Valores falsos de propósito.
 */
const TENANT = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const ALVO_ID = "33333333-3333-3333-3333-333333333333";
const PROJETO = "44444444-4444-4444-4444-444444444444";

const h = vi.hoisted(() => ({
  ordem: [] as string[],
  atual: null as string | null,
  rpc: vi.fn(),
  upsert: vi.fn(),
  del: vi.fn(),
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
        maybeSingle: async () => ({ data: { id: PROJETO, nome: "Projeto X", cancelada_em: null, email: "ana@cliente.test" }, error: null }),
      };
      return c;
    },
  }),
}));
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      if (tabela !== "projeto_membership") throw new Error(`tabela inesperada ${tabela}`);
      const c = {
        select: () => c,
        eq: () => c,
        maybeSingle: async () => ({ data: h.atual ? { role: h.atual } : null, error: null }),
        upsert: async (...a: unknown[]) => {
          h.ordem.push("efeito:upsert");
          h.upsert(...a);
          return { error: null };
        },
        delete: () => ({
          eq: () => ({
            eq: async () => {
              h.ordem.push("efeito:delete");
              h.del();
              return { error: null };
            },
          }),
        }),
      };
      return c;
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
  notificarObraAtribuida: vi.fn(async () => true),
  notificarPerfilAlterado: vi.fn(),
  notificarLinkSenhaGerado: vi.fn(),
}));
vi.mock("../usuario/convite", () => ({
  criarContaConvidada: vi.fn(async () => ({ ok: true, userId: "55555555-5555-5555-5555-555555555555" })),
  gerarLinkConvite: vi.fn(async () => ({ ok: true, actionLink: "https://app.exemplo.test/convite?token=FALSO" })),
  recusaPorContaCancelada: vi.fn(async () => null),
}));
vi.mock("@/lib/app-url", () => ({ urlDaAplicacao: () => "https://app.exemplo.test" }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { salvarMembershipAction, removerMembershipAction, convidarUsuarioAction } from "../usuario/actions";

beforeEach(() => {
  h.ordem.length = 0;
  h.atual = null;
  h.upsert.mockReset();
  h.del.mockReset();
  h.rpc.mockReset().mockImplementation(async (nome: string, args: Record<string, unknown>) => {
    h.ordem.push(`rpc:${nome}:${String(args.p_evento)}`);
    return { data: [{ alvo_nome: "Ana", alvo_email: "ana@cliente.test" }], error: null };
  });
  h.ctx = { userId: ADMIN_ID, tenantId: TENANT, isTenantAdmin: true, isPlatformAdmin: false };
});

const args = () => h.rpc.mock.calls[0][1] as Record<string, unknown>;

describe("salvarMembershipAction — trilha com autor", () => {
  it("sem vínculo atual: registra vinculo_projeto_incluido ANTES de gravar, com projeto e papel", async () => {
    expect(await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" })).toEqual({ ok: true });
    expect(h.ordem).toEqual(["rpc:registrar_evento_acesso:vinculo_projeto_incluido", "efeito:upsert"]);
    expect(args()).toMatchObject({ p_alvo: ALVO_ID, p_projeto: PROJETO, p_papel: "gestor" });
    expect(args().p_papel_antes ?? null).toBeNull();
    expect(JSON.stringify(args())).not.toMatch(/@|token/i);
  });

  it("com vínculo atual de outro papel: registra vinculo_projeto_papel_alterado com o papel anterior", async () => {
    h.atual = "leitor";
    expect(await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" })).toEqual({ ok: true });
    expect(h.ordem).toEqual(["rpc:registrar_evento_acesso:vinculo_projeto_papel_alterado", "efeito:upsert"]);
    expect(args()).toMatchObject({ p_projeto: PROJETO, p_papel: "gestor", p_papel_antes: "leitor" });
  });

  it("mesmo papel de antes: nada muda, então não há evento", async () => {
    h.atual = "gestor";
    expect(await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" })).toEqual({ ok: true });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("registro recusado: o vínculo NÃO muda", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" });
    expect(r.ok).toBe(false);
    expect(h.upsert).not.toHaveBeenCalled();
  });

  it("registro falha por outro motivo: o vínculo NÃO muda e a frase diz que nada foi alterado", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const r = await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Nada foi alterado") });
    expect(h.upsert).not.toHaveBeenCalled();
  });
});

describe("removerMembershipAction — trilha com autor", () => {
  it("com vínculo: registra vinculo_projeto_removido com o papel que tinha ANTES de apagar", async () => {
    h.atual = "operador";
    expect(await removerMembershipAction(ALVO_ID, PROJETO)).toEqual({ ok: true });
    expect(h.ordem).toEqual(["rpc:registrar_evento_acesso:vinculo_projeto_removido", "efeito:delete"]);
    expect(args()).toMatchObject({ p_alvo: ALVO_ID, p_projeto: PROJETO, p_papel_antes: "operador" });
  });

  it("sem vínculo: não há o que registrar", async () => {
    expect(await removerMembershipAction(ALVO_ID, PROJETO)).toEqual({ ok: true });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("registro recusado: o vínculo NÃO é apagado", async () => {
    h.atual = "operador";
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await removerMembershipAction(ALVO_ID, PROJETO);
    expect(r.ok).toBe(false);
    expect(h.del).not.toHaveBeenCalled();
  });
});

describe("convidarUsuarioAction — o primeiro vínculo do convite também deixa o autor", () => {
  const convite = { email: "nova.pessoa@cliente.test", nome: "Nova Pessoa", projeto_id: PROJETO, role: "operador" };

  it("registra vinculo_projeto_incluido para a conta nova ANTES de gravar o vínculo, sem e-mail nem token no pedido", async () => {
    const r = await convidarUsuarioAction(convite);
    expect(r.ok).toBe(true);
    expect(h.ordem).toEqual(["rpc:registrar_evento_acesso:vinculo_projeto_incluido", "efeito:upsert"]);
    expect(args()).toMatchObject({ p_alvo: "55555555-5555-5555-5555-555555555555", p_projeto: PROJETO, p_papel: "operador" });
    expect(JSON.stringify(args())).not.toMatch(/@|token/i);
  });

  it("registro recusado: o vínculo NÃO é gravado", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await convidarUsuarioAction(convite);
    expect(r.ok).toBe(false);
    expect(h.upsert).not.toHaveBeenCalled();
  });
});
