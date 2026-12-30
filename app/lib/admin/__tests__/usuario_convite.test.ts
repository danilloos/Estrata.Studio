import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * D-B (validação em produção, 2026-09-28): quem aceita um convite
 * ganha papel SÓ no projeto (concessão) do convite — menor privilégio. O
 * convite grava exatamente uma `projeto_membership`, nunca uma por projeto do
 * tenant. Casos de projeto criado depois e do admin do cliente: RLS C165–C167
 * (`db/tests/rls_isolation_test.sql`) e `lib/__tests__/auth.test.ts`.
 */

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const NOVO_ID = "33333333-3333-3333-3333-333333333333";
const PROJETO_CONVITE = "44444444-4444-4444-4444-444444444444";
const PROJETO_OUTRO = "55555555-5555-5555-5555-555555555555";
const PROJETO_OUTRO_TENANT = "66666666-6666-6666-6666-666666666666";

/** Projetos que a RLS deixa o admin do tenant ver. */
const PROJETOS_DO_TENANT = [
  { id: PROJETO_CONVITE, nome: "Concessão do convite" },
  { id: PROJETO_OUTRO, nome: "Outra concessão do mesmo cliente" },
];

function chain(resolve: (filtros: Record<string, unknown>) => unknown) {
  const filtros: Record<string, unknown> = {};
  const c = {
    eq: (col: string, val: unknown) => {
      filtros[col] = val;
      return c;
    },
    maybeSingle: () => Promise.resolve({ data: resolve(filtros), error: null }),
  };
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user: { id: ADMIN_ID } } }) },
      rpc: (...a: unknown[]) => rpcMock(...a),
      from: (table: string) => ({
        select: () => {
          if (table === "app_user") return chain(() => ({ is_tenant_admin: true }));
          if (table === "tenant") return chain(() => ({ id: TENANT_ID, nome: "Cliente X" }));
          if (table === "projeto")
            return chain((f) => PROJETOS_DO_TENANT.find((p) => p.id === f.id) ?? null);
          throw new Error(`tabela inesperada: ${table}`);
        },
      }),
    }),
}));

// §Migracao-Neon §3: identidade e token de senha saem de lib/neon/usuarios (SQL no Neon Auth).
const createUserMock = vi.fn();
const generateLinkMock = vi.fn();
const upsertMock = vi.fn();
const rpcMock = vi.fn();
/** Chamadas da função atômica de vínculo (a sessão também chama outras funções de permissão). */
const chamadasDeVinculo = () => rpcMock.mock.calls.filter(([nome]) => nome === "definir_vinculo_projeto");
const adminFromMock = vi.fn((_table: string) => ({ upsert: upsertMock }));

vi.mock("@/lib/neon/usuarios", () => ({
  CONVITE_TTL_HORAS: 24,
  criarUsuario: (...a: unknown[]) => createUserMock(...a),
  emitirTokenSenha: (...a: unknown[]) => generateLinkMock(...a),
  definirBloqueio: vi.fn(),
  estadosDeAuth: vi.fn().mockResolvedValue(new Map()),
  removerUsuario: vi.fn(),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => adminFromMock(table),
  }),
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

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { convidarUsuarioAction } from "../usuario/actions";
import { criarContaConvidada, gerarLinkConvite } from "../usuario/convite";

const CONVITE = {
  email: "novo@cliente.com",
  nome: "Pessoa Nova",
  projeto_id: PROJETO_CONVITE,
  role: "operador",
};

describe("convidarUsuarioAction — escopo do projeto (D-B)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createUserMock.mockResolvedValue({ ok: true, userId: NOVO_ID });
    generateLinkMock.mockResolvedValue("tok-x");
    upsertMock.mockResolvedValue({ error: null });
    // As outras funções do banco (permissões da sessão) seguem respondendo "não" como antes; só o vínculo devolve a linha.
    rpcMock.mockImplementation(async (nome: string) =>
      nome === "definir_vinculo_projeto"
        ? {
            data: [{ mudou: true, tipo: "vinculo_projeto_incluido", papel_antes: null, papel_novo: "operador", alvo_nome: "Pessoa Nova", projeto_nome: "Concessão do convite" }],
            error: null,
          }
        : { data: false, error: null }
    );
    notificarConviteMock.mockResolvedValue(true);
  });

  // 0190: o vínculo do convite é gravado pela função atômica do banco (vínculo + evento com o autor numa transação), não
  // mais por escrita direta com a conexão do dono do banco.
  it("vincula UMA vez, só no projeto do convite, pela função atômica do banco", async () => {
    const result = await convidarUsuarioAction(CONVITE);

    expect(result.ok).toBe(true);
    expect(chamadasDeVinculo()).toEqual([
      ["definir_vinculo_projeto", { p_alvo: NOVO_ID, p_projeto: PROJETO_CONVITE, p_papel: "operador" }],
    ]);
    expect(adminFromMock).not.toHaveBeenCalled();
    expect(upsertMock).not.toHaveBeenCalled();
    expect(JSON.stringify(rpcMock.mock.calls)).not.toContain(PROJETO_OUTRO);
  });

  it("conta nasce no tenant do admin, com o nome do convite (sem senha — pendente)", async () => {
    await convidarUsuarioAction(CONVITE);

    expect(createUserMock).toHaveBeenCalledWith({
      email: CONVITE.email,
      nome: CONVITE.nome,
      tenantId: TENANT_ID,
    });
  });

  it("token emitido para o usuário novo, com validade do convite", async () => {
    await convidarUsuarioAction(CONVITE);

    expect(generateLinkMock).toHaveBeenCalledWith(NOVO_ID, 24);
  });

  it("falha ao emitir o token → erro, sem membership nem e-mail", async () => {
    generateLinkMock.mockRejectedValue(new Error("db down"));

    const result = await convidarUsuarioAction(CONVITE);

    expect(result).toEqual({
      ok: false,
      error: "Usuário criado, mas falhou ao gerar o link de convite.",
    });
    expect(chamadasDeVinculo()).toHaveLength(0);
    expect(notificarConviteMock).not.toHaveBeenCalled();
  });

  it("e-mail já cadastrado → mensagem específica", async () => {
    createUserMock.mockResolvedValue({ ok: false, jaExiste: true });

    const result = await convidarUsuarioAction(CONVITE);

    expect(result).toEqual({ ok: false, error: "Já existe uma conta com este e-mail." });
    expect(generateLinkMock).not.toHaveBeenCalled();
  });

  it("sucesso envia o link de /convite com o token pelo notificarConvite", async () => {
    await convidarUsuarioAction(CONVITE);

    expect(notificarConviteMock).toHaveBeenCalledWith(
      expect.objectContaining({
        email: CONVITE.email,
        actionLink: expect.stringMatching(/\/convite\?token=tok-x$/),
      })
    );
  });

  it("e-mail enviado → ok simples, sem expor o link", async () => {
    const result = await convidarUsuarioAction(CONVITE);

    expect(result).toEqual({ ok: true });
  });

  // T-214 D1: o admin precisa ver a falha do envio e poder mandar o link por outro canal.
  it("e-mail NÃO enviado → ok com emailEnviado=false e o link para copiar", async () => {
    notificarConviteMock.mockResolvedValue(false);

    const result = await convidarUsuarioAction(CONVITE);

    expect(result).toEqual({
      ok: true,
      emailEnviado: false,
      conviteLink: expect.stringMatching(/\/convite\?token=tok-x$/),
    });
  });

  it("projeto de outro tenant (invisível pela RLS) → NEGADO sem criar conta nem membership", async () => {
    const result = await convidarUsuarioAction({ ...CONVITE, projeto_id: PROJETO_OUTRO_TENANT });

    expect(result.ok).toBe(false);
    expect(createUserMock).not.toHaveBeenCalled();
    expect(chamadasDeVinculo()).toHaveLength(0);
  });

  it("papel inválido → erro de campo sem escrever nada", async () => {
    const result = await convidarUsuarioAction({ ...CONVITE, role: "superusuario" });

    expect(result.ok).toBe(false);
    expect(createUserMock).not.toHaveBeenCalled();
    expect(chamadasDeVinculo()).toHaveLength(0);
  });
});

describe("convite.ts — passos de Auth (T-168, §Migracao-Neon)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("criarContaConvidada devolve o userId", async () => {
    createUserMock.mockResolvedValue({ ok: true, userId: NOVO_ID });
    const r = await criarContaConvidada({ email: "a@b.com", nome: "A", tenantId: TENANT_ID });
    expect(r).toEqual({ ok: true, userId: NOVO_ID });
  });

  it("criarContaConvidada com e-mail existente → jaExiste", async () => {
    createUserMock.mockResolvedValue({ ok: false, jaExiste: true });
    const r = await criarContaConvidada({ email: "a@b.com", nome: "A", tenantId: TENANT_ID });
    expect(r).toEqual({ ok: false, error: "Já existe uma conta com este e-mail.", jaExiste: true });
  });

  it("criarContaConvidada com falha de banco → erro genérico, sem lançar", async () => {
    createUserMock.mockRejectedValue(new Error("db"));
    const r = await criarContaConvidada({ email: "a@b.com", nome: "A", tenantId: TENANT_ID });
    expect(r.ok).toBe(false);
  });

  it("gerarLinkConvite monta link absoluto de /convite com o token", async () => {
    generateLinkMock.mockResolvedValue("abc");
    const r = await gerarLinkConvite(NOVO_ID);
    expect(r).toEqual({ ok: true, actionLink: expect.stringMatching(/^https?:\/\/.+\/convite\?token=abc$/) });
  });

  it("gerarLinkConvite com NEXT_PUBLIC_APP_URL vazia (ARG de build sem valor) cai no padrão neutro local", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.resetModules();
    const { gerarLinkConvite: gerarComEnvVazia } = await import("../usuario/convite");
    generateLinkMock.mockResolvedValue("abc");
    const r = await gerarComEnvVazia(NOVO_ID);
    vi.unstubAllEnvs();
    expect(r).toEqual({ ok: true, actionLink: "http://localhost:3000/convite?token=abc" });
  });

  it("gerarLinkConvite em produção sem NEXT_PUBLIC_APP_URL: falha clara, sem link relativo", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.resetModules();
    const { gerarLinkConvite: gerarSemUrl } = await import("../usuario/convite");
    generateLinkMock.mockResolvedValue("abc");
    const r = await gerarSemUrl(NOVO_ID);
    vi.unstubAllEnvs();
    expect(r.ok).toBe(false);
  });

  it("gerarLinkConvite com erro de banco → ok:false", async () => {
    generateLinkMock.mockRejectedValue(new Error("db"));
    const r = await gerarLinkConvite(NOVO_ID);
    expect(r.ok).toBe(false);
  });
});
