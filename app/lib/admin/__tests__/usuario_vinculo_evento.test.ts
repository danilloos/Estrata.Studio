import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Incluir, mudar o papel e retirar alguém de um projeto (0190): a action chama SÓ a função atômica do banco
 * (`definir_vinculo_projeto`), com a sessão de quem administra; o vínculo e o evento com o autor nascem na mesma transação,
 * lá dentro. Aqui o banco é simulado: prova-se que a action não escreve o vínculo por fora (conexão do dono do banco), não
 * usa mais a função genérica de evento, avisa a pessoa só quando algo mudou e traduz as recusas. A regra em si (estado
 * decide o tipo, sem mudança não grava, trava) está em banco: casos C820 a C827 da suíte de acesso e
 * `db/tests/vinculo_concorrencia_test.sh`. Valores falsos de propósito.
 */
const TENANT = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const ALVO_ID = "33333333-3333-3333-3333-333333333333";
const PROJETO = "44444444-4444-4444-4444-444444444444";
const CONTA_NOVA = "55555555-5555-5555-5555-555555555555";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  avisar: vi.fn(),
  escritasPorFora: vi.fn(),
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
// A conexão do dono do banco NÃO pode mais escrever vínculo: qualquer uso dela quebra o teste.
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      h.escritasPorFora(tabela);
      throw new Error(`a action não deve usar a conexão do dono do banco (${tabela})`);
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
  notificarConvite: vi.fn(async () => true),
  notificarAcessoCancelado: vi.fn(),
  notificarObraAtribuida: (...a: unknown[]) => h.avisar(...a),
  notificarPerfilAlterado: vi.fn(),
  notificarLinkSenhaGerado: vi.fn(),
}));
vi.mock("../usuario/convite", () => ({
  criarContaConvidada: vi.fn(async () => ({ ok: true, userId: CONTA_NOVA })),
  gerarLinkConvite: vi.fn(async () => ({ ok: true, actionLink: "https://app.exemplo.test/convite?token=FALSO" })),
  recusaPorContaCancelada: vi.fn(async () => null),
}));
vi.mock("@/lib/app-url", () => ({ urlDaAplicacao: () => "https://app.exemplo.test" }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { salvarMembershipAction, removerMembershipAction, convidarUsuarioAction, definirLaboratorioUsuarioAction } from "../usuario/actions";

const linha = (extra: Record<string, unknown> = {}) => ({
  mudou: true,
  tipo: "vinculo_projeto_incluido",
  papel_antes: null,
  papel_novo: "gestor",
  alvo_nome: "Ana",
  projeto_nome: "Projeto X",
  ...extra,
});

beforeEach(() => {
  h.rpc.mockReset().mockResolvedValue({ data: [linha()], error: null });
  h.avisar.mockReset().mockResolvedValue(true);
  h.escritasPorFora.mockReset();
  h.ctx = { userId: ADMIN_ID, tenantId: TENANT, isTenantAdmin: true, isPlatformAdmin: false };
});

describe("salvarMembershipAction — ato único no banco", () => {
  it("chama só a função atômica, com alvo, projeto e papel; nada de escrita por fora nem da função genérica de evento", async () => {
    expect(await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" })).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith("definir_vinculo_projeto", { p_alvo: ALVO_ID, p_projeto: PROJETO, p_papel: "gestor" });
    expect(h.escritasPorFora).not.toHaveBeenCalled();
  });

  it("mudou: avisa a pessoa; sem mudança (mesmo papel): não avisa e devolve ok", async () => {
    await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" });
    expect(h.avisar).toHaveBeenCalledTimes(1);
    h.avisar.mockClear();
    h.rpc.mockResolvedValue({ data: [linha({ mudou: false, tipo: null, papel_novo: null })], error: null });
    expect(await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" })).toEqual({ ok: true });
    expect(h.avisar).not.toHaveBeenCalled();
  });

  it("aceita a resposta como objeto único (Data API) e como lista (conexão direta)", async () => {
    h.rpc.mockResolvedValue({ data: linha(), error: null });
    expect(await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "operador" })).toEqual({ ok: true });
  });

  it("sem permissão (42501): negado; estado que não permite (22023): frase 'nada foi alterado'", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    expect(await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" })).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    h.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "x" } });
    const r = await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Nada foi alterado") });
    expect(h.avisar).not.toHaveBeenCalled();
  });

  it("função não encontrada (PGRST202 ou 42883): frase de 'serviço de dados ainda não recarregou', sem aviso a ninguém", async () => {
    for (const code of ["PGRST202", "42883"]) {
      h.rpc.mockResolvedValue({ data: null, error: { code, message: "Could not find the function public.definir_vinculo_projeto" } });
      const r = await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" });
      expect(r).toEqual({
        ok: false,
        error: "O sistema foi atualizado e o serviço de dados ainda não recarregou. Tente de novo em instantes ou avise o suporte.",
      });
    }
    expect(h.avisar).not.toHaveBeenCalled();
  });

  it("falha qualquer do banco: erro sem detalhe técnico e ninguém é avisado", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom com dados internos" } });
    const r = await salvarMembershipAction(ALVO_ID, { projeto_id: PROJETO, role: "gestor" });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("boom");
    expect(h.avisar).not.toHaveBeenCalled();
  });
});

describe("removerMembershipAction — ato único no banco", () => {
  it("retirar = a mesma função com papel nulo; nada por fora", async () => {
    h.rpc.mockResolvedValue({ data: [linha({ tipo: "vinculo_projeto_removido", papel_antes: "operador", papel_novo: null })], error: null });
    expect(await removerMembershipAction(ALVO_ID, PROJETO)).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("definir_vinculo_projeto", { p_alvo: ALVO_ID, p_projeto: PROJETO, p_papel: null });
    expect(h.escritasPorFora).not.toHaveBeenCalled();
  });

  it("quem não tem vínculo: 'sem mudança' vira ok, sem erro", async () => {
    h.rpc.mockResolvedValue({ data: [linha({ mudou: false, tipo: null, papel_novo: null })], error: null });
    expect(await removerMembershipAction(ALVO_ID, PROJETO)).toEqual({ ok: true });
  });

  it("recusado pelo banco: o erro volta", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    expect((await removerMembershipAction(ALVO_ID, PROJETO)).ok).toBe(false);
  });
});

describe("definirLaboratorioUsuarioAction — o laboratório de quem recebe testemunho (0245)", () => {
  const LAB = "66666666-6666-4666-8666-666666666666";
  const PROJ = PROJETO;

  it("liga e desliga pela função do banco; nada por fora", async () => {
    h.rpc.mockResolvedValue({ data: true, error: null });
    expect(await definirLaboratorioUsuarioAction(ALVO_ID, { projeto_id: PROJ, laboratorio_id: LAB })).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("definir_laboratorio_usuario", { p_alvo: ALVO_ID, p_projeto: PROJ, p_laboratorio: LAB });
    expect(await definirLaboratorioUsuarioAction(ALVO_ID, { projeto_id: PROJ, laboratorio_id: null })).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenLastCalledWith("definir_laboratorio_usuario", { p_alvo: ALVO_ID, p_projeto: PROJ, p_laboratorio: null });
    expect(h.escritasPorFora).not.toHaveBeenCalled();
  });

  it("nada mudou (falso) também é ok", async () => {
    h.rpc.mockResolvedValue({ data: false, error: null });
    expect(await definirLaboratorioUsuarioAction(ALVO_ID, { projeto_id: PROJ, laboratorio_id: LAB })).toEqual({ ok: true });
  });

  it("quem não administra e pedido malformado não chegam ao banco", async () => {
    expect((await definirLaboratorioUsuarioAction(ALVO_ID, { projeto_id: PROJ, laboratorio_id: "x" })).ok).toBe(false);
    h.ctx = { userId: ADMIN_ID, tenantId: TENANT, isTenantAdmin: false, isPlatformAdmin: false };
    expect(await definirLaboratorioUsuarioAction(ALVO_ID, { projeto_id: PROJ, laboratorio_id: LAB })).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("recusas do banco viram frase, sem detalhe técnico", async () => {
    const recusa = async (code: string) => {
      h.rpc.mockResolvedValue({ data: null, error: { code, message: "interno" } });
      return (await definirLaboratorioUsuarioAction(ALVO_ID, { projeto_id: PROJ, laboratorio_id: LAB })).error;
    };
    expect(await recusa("42501")).toBe("Sem permissão para esta operação.");
    expect(await recusa("P0002")).toBe("A pessoa não tem mais o papel Laboratório neste projeto. Atualize a página.");
    expect(await recusa("23503")).toBe("Escolha um laboratório ativo do cadastro.");
    expect(await recusa("XX000")).not.toContain("interno");
  });
});

describe("convidarUsuarioAction — o primeiro vínculo também é o ato único", () => {
  const convite = { email: "nova.pessoa@cliente.test", nome: "Nova Pessoa", projeto_id: PROJETO, role: "operador" };

  it("vincula a conta nova pela função atômica, sem e-mail nem token no pedido e sem escrita por fora", async () => {
    const r = await convidarUsuarioAction(convite);
    expect(r.ok).toBe(true);
    expect(h.rpc).toHaveBeenCalledWith("definir_vinculo_projeto", { p_alvo: CONTA_NOVA, p_projeto: PROJETO, p_papel: "operador" });
    expect(JSON.stringify(h.rpc.mock.calls)).not.toMatch(/@|token/i);
    expect(h.escritasPorFora).not.toHaveBeenCalled();
  });

  it("falha ao vincular: o erro diz que a conta foi criada e o vínculo não", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await convidarUsuarioAction(convite);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Usuário criado, mas falhou ao vincular") });
  });
});
