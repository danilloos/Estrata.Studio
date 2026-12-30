import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * P-12 (mudança 2): criar cliente pela tela também cria o administrador DA EMPRESA
 * (conta convidada, nunca da plataforma) e envia o convite. Empresa e conta saem numa
 * só transação: e-mail repetido não deixa cliente órfão. A prova em banco de verdade
 * está em `db/tests/cliente_com_admin_test.sh`; aqui o banco é simulado.
 */

const TENANT_NOVO = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const NOVO_ADMIN = "33333333-3333-3333-3333-333333333333";
const PEPPER = "pepper-teste";

const m = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  criarUsuario: vi.fn(),
  inserirTokenSenha: vi.fn(),
  contaCanceladaPorHmac: vi.fn(),
  notificarConvite: vi.fn(),
  autor: vi.fn(),
  tenantErro: { valor: null as unknown },
  linha: { valor: null as unknown },
  textos: [] as string[],
  commits: { n: 0 },
  rollbacks: { n: 0 },
  begins: { n: 0 },
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: m.getUser },
      rpc: m.rpc,
      from: (table: string) => {
        if (table === "app_user") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { is_tenant_admin: false } }) }) }) };
        }
        if (table === "tenant") return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: "x" } }) }) };
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

/** Banco falso: `begin` roda o corpo e conta commit ou rollback; guarda o texto de cada comando. */
vi.mock("@/lib/supabase-admin", () => {
  const tx: any = (strings: TemplateStringsArray | object, ...valores: unknown[]) => {
    if (!Array.isArray(strings)) {
      m.linha.valor = strings;
      return { marcador: true };
    }
    const texto = (strings as unknown as string[]).join("?");
    m.textos.push(texto);
    if (/insert into public\.tenant/i.test(texto)) {
      if (m.tenantErro.valor) return Promise.reject(m.tenantErro.valor);
      return Promise.resolve([{ id: TENANT_NOVO }]);
    }
    if (/app\.autor/.test(texto)) m.autor(valores[0]);
    return Promise.resolve([]);
  };
  const sql: any = {
    begin: async (fn: (t: unknown) => Promise<unknown>) => {
      m.begins.n++;
      try {
        const r = await fn(tx);
        m.commits.n++;
        return r;
      } catch (e) {
        m.rollbacks.n++;
        throw e;
      }
    },
  };
  // `insert` direto (caminho antigo, fora da transação) fica registrado: o teste de sucesso exige que NÃO seja usado.
  return {
    adminSql: () => sql,
    createAdminClient: () => ({
      from: () => ({ insert: () => { m.textos.push("insert-fora-da-transacao"); return Promise.resolve({ error: null }); } }),
      storage: {},
    }),
  };
});

vi.mock("@/lib/neon/usuarios", () => ({
  CONVITE_TTL_HORAS: 24,
  criarUsuario: m.criarUsuario,
  inserirTokenSenha: m.inserirTokenSenha,
  emitirTokenSenha: vi.fn(),
  definirBloqueio: vi.fn(),
  estadosDeAuth: vi.fn().mockResolvedValue(new Map()),
  removerUsuario: vi.fn(),
}));
vi.mock("@/lib/app-url", () => ({ urlDaAplicacao: () => "https://app.exemplo.com.br" }));
vi.mock("@/lib/conta/identidade", () => ({ contaCanceladaPorHmac: m.contaCanceladaPorHmac }));
vi.mock("@/lib/notifications/templates", () => ({
  notificarConvite: m.notificarConvite,
  notificarAcessoCancelado: vi.fn(),
  notificarObraAtribuida: vi.fn(),
  notificarPerfilAlterado: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: m.logger }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { criarTenantAction } from "../tenant/actions";

const ENTRADA = {
  nome: "Concessionária Exemplo",
  slug: "concessionaria-exemplo",
  cnpj: "",
  admin_nome: "Ana Exemplo",
  admin_email: "ana@exemplo.com.br",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CONTA_EMAIL_PEPPER", PEPPER);
  m.textos.length = 0;
  m.commits.n = 0;
  m.rollbacks.n = 0;
  m.begins.n = 0;
  m.tenantErro.valor = null;
  m.getUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
  m.rpc.mockResolvedValue({ data: true, error: null });
  m.criarUsuario.mockResolvedValue({ ok: true, userId: NOVO_ADMIN });
  m.inserirTokenSenha.mockResolvedValue("TOKEN-DE-TESTE");
  m.contaCanceladaPorHmac.mockResolvedValue(null);
  m.notificarConvite.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe("criarTenantAction — cliente com administrador da empresa", () => {
  it("quem não é administrador da plataforma é negado e nada é gravado", async () => {
    m.rpc.mockResolvedValue({ data: false, error: null });
    const r = await criarTenantAction(ENTRADA);
    expect(r.ok).toBe(false);
    expect(m.begins.n).toBe(0);
    expect(m.criarUsuario).not.toHaveBeenCalled();
    expect(m.notificarConvite).not.toHaveBeenCalled();
  });

  it("exige nome e e-mail do administrador, sem gravar", async () => {
    const r = await criarTenantAction({ ...ENTRADA, admin_nome: "", admin_email: "isto-nao-e-email" });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors).toHaveProperty("admin_nome");
    expect(r.fieldErrors).toHaveProperty("admin_email");
    expect(m.begins.n).toBe(0);
  });

  it("sem os campos do administrador (formulário antigo) também recusa", async () => {
    const r = await criarTenantAction({ nome: ENTRADA.nome, slug: ENTRADA.slug, cnpj: "" });
    expect(r.ok).toBe(false);
    expect(m.begins.n).toBe(0);
  });

  it("sucesso com motor de e-mail: empresa e conta numa transação, administrador SÓ da empresa, convite enviado, link não sai", async () => {
    const r = await criarTenantAction(ENTRADA);
    expect(r).toEqual({ ok: true });
    expect(m.begins.n).toBe(1);
    expect(m.commits.n).toBe(1);
    expect(m.autor).toHaveBeenCalledWith(USER_ID);
    expect(m.criarUsuario).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "ana@exemplo.com.br",
        nome: "Ana Exemplo",
        tenantId: TENANT_NOVO,
        isTenantAdmin: true,
        db: expect.anything(),
      }),
    );
    // Nenhum comando toca em platform_admin: o convidado nunca ganha poder de plataforma.
    expect(m.textos.some((t) => /platform_admin/i.test(t))).toBe(false);
    expect(m.textos).not.toContain("insert-fora-da-transacao");
    expect(m.notificarConvite).toHaveBeenCalledTimes(1);
    const envio = m.notificarConvite.mock.calls[0][0];
    expect(envio).toMatchObject({ email: "ana@exemplo.com.br", tenantNome: "Concessionária Exemplo", nome: "Ana Exemplo" });
    expect(envio.actionLink).toBe("https://app.exemplo.com.br/convite?token=TOKEN-DE-TESTE");
    expect(envio.projetoNome).toBeUndefined();
  });

  it("sem motor de e-mail: devolve o link ao administrador da plataforma", async () => {
    m.notificarConvite.mockResolvedValue(false);
    const r = await criarTenantAction(ENTRADA);
    expect(r).toEqual({
      ok: true,
      emailEnviado: false,
      conviteLink: "https://app.exemplo.com.br/convite?token=TOKEN-DE-TESTE",
    });
  });

  it("e-mail que já tem conta: recusa, desfaz a transação e não deixa cliente órfão", async () => {
    m.criarUsuario.mockResolvedValue({ ok: false, jaExiste: true });
    const r = await criarTenantAction(ENTRADA);
    expect(r.ok).toBe(false);
    expect(r.error).toBe("Já existe uma conta com este e-mail.");
    expect(r.fieldErrors).toHaveProperty("admin_email");
    expect(m.commits.n).toBe(0);
    expect(m.rollbacks.n).toBe(1);
    expect(m.inserirTokenSenha).not.toHaveBeenCalled();
    expect(m.notificarConvite).not.toHaveBeenCalled();
  });

  it("e-mail de conta cancelada: recusa antes de gravar qualquer coisa", async () => {
    m.contaCanceladaPorHmac.mockResolvedValue({ userId: "cancelado" });
    const r = await criarTenantAction(ENTRADA);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/conta cancelada/);
    expect(m.begins.n).toBe(0);
    expect(m.criarUsuario).not.toHaveBeenCalled();
  });

  it("slug repetido: erro no campo, transação desfeita e nenhum convite", async () => {
    m.tenantErro.valor = Object.assign(new Error("duplicate key"), { code: "23505" });
    const r = await criarTenantAction(ENTRADA);
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.slug).toMatch(/já em uso/);
    expect(m.rollbacks.n).toBe(1);
    expect(m.criarUsuario).not.toHaveBeenCalled();
    expect(m.notificarConvite).not.toHaveBeenCalled();
  });

  // Adaptados de `tenant_extra_actions.test.ts` (o insert agora vai na transação, não por `createAdminClient`).
  it("grava a empresa com os campos do formulário (CNPJ, status ativo)", async () => {
    const r = await criarTenantAction({ ...ENTRADA, cnpj: "12345678000190" });
    expect(r.ok).toBe(true);
    expect(m.linha.valor).toEqual({
      nome: "Concessionária Exemplo",
      slug: "concessionaria-exemplo",
      cnpj: "12345678000190",
      status: "ativo",
      cor_acento: "#0B4F86",
      politica_qualidade_nome: null,
      politica_qualidade_codigo: null,
    });
  });

  it("T-227 S2.1: grava a política de qualidade (trim; vazio vira null)", async () => {
    await criarTenantAction({
      ...ENTRADA,
      politica_qualidade_nome: "  Política de Controle Tecnológico de Obras ",
      politica_qualidade_codigo: "  ",
    });
    expect(m.linha.valor).toMatchObject({
      politica_qualidade_nome: "Política de Controle Tecnológico de Obras",
      politica_qualidade_codigo: null,
    });
  });

  it("falha ao gerar o link: desfaz tudo e avisa", async () => {
    m.inserirTokenSenha.mockRejectedValue(new Error("falha"));
    const r = await criarTenantAction(ENTRADA);
    expect(r.ok).toBe(false);
    expect(m.commits.n).toBe(0);
    expect(m.notificarConvite).not.toHaveBeenCalled();
  });
});
