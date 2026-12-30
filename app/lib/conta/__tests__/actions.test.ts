import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Cancelar e restaurar a própria conta — SPECS-Pavicycle.studio.md
 * §Conta-Cancelamento §3/§5. O SQL vive em `../identidade` (testado à parte);
 * aqui o que se prova é o fluxo das actions: guardas, falha fechada sem
 * pepper, anti-enumeração e o que NUNCA vai para o log.
 */

const m = vi.hoisted(() => ({
  cookieSet: vi.fn(),
  requireUser: vi.fn(),
  signInEmail: vi.fn(),
  resetPassword: vi.fn(),
  getJwt: vi.fn().mockResolvedValue("jwt"),
  estourouLimite: vi.fn().mockReturnValue(false),
  buscarUsuarioPorEmail: vi.fn(),
  emitirTokenSenha: vi.fn(),
  notificarRestauracaoConta: vi.fn().mockResolvedValue(undefined),
  lerConta: vi.fn(),
  ehPlatformAdmin: vi.fn(),
  outroAdminAtivo: vi.fn(),
  cancelarIdentidade: vi.fn(),
  contaCanceladaPorHmac: vi.fn(),
  prepararRestauracao: vi.fn(),
  alvoDaRestauracao: vi.fn(),
  reativarIdentidade: vi.fn(),
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  UltimoAdminError: class UltimoAdminError extends Error {},
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: vi.fn(), set: m.cookieSet }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: m.requireUser }));
vi.mock("@/lib/logger", () => ({ logger: m.logger }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: m.estourouLimite }));
vi.mock("@/lib/app-url", () => ({ APP_URL: "https://app.test" }));
vi.mock("@/lib/notifications/templates", () => ({
  notificarRestauracaoConta: m.notificarRestauracaoConta,
}));
vi.mock("@/lib/neon/auth-client", () => ({
  signInEmail: m.signInEmail,
  resetPassword: m.resetPassword,
  getJwt: m.getJwt,
}));
vi.mock("@/lib/neon/usuarios", () => ({
  RECUPERACAO_TTL_HORAS: 1,
  buscarUsuarioPorEmail: m.buscarUsuarioPorEmail,
  emitirTokenSenha: m.emitirTokenSenha,
}));
vi.mock("../identidade", () => ({
  lerConta: m.lerConta,
  ehPlatformAdmin: m.ehPlatformAdmin,
  outroAdminAtivo: m.outroAdminAtivo,
  cancelarIdentidade: m.cancelarIdentidade,
  contaCanceladaPorHmac: m.contaCanceladaPorHmac,
  prepararRestauracao: m.prepararRestauracao,
  alvoDaRestauracao: m.alvoDaRestauracao,
  reativarIdentidade: m.reativarIdentidade,
  UltimoAdminError: m.UltimoAdminError,
}));

import {
  cancelarContaAction,
  restaurarContaComTokenAction,
  solicitarRestauracaoAction,
} from "../actions";
import { emailHmac } from "../email_hmac";
import {
  FRASE_LOGIN_INDISPONIVEL,
  fraseUltimoAdministrador,
  LoginIndisponivelError,
} from "@/lib/acesso/ultimo_administrador";
import { APP_JWT_COOKIE, APP_SESSION_COOKIE } from "@/lib/neon/session";
import { ACTIVE_OBRA_COOKIE } from "@/lib/auth-cookie";
import { LAST_SEEN_COOKIE } from "@/lib/session-timeout";

const ID = "11111111-1111-1111-1111-111111111111";
const EMAIL = "ana@x.com";
const PEPPER = "pepper-secreto";

/** Nada de e-mail, senha, token, HMAC nem pepper em nenhuma chamada do logger. */
function semPiiNoLog(...segredos: string[]) {
  const tudo = JSON.stringify(
    [m.logger.error, m.logger.warn, m.logger.info].flatMap((f) => f.mock.calls)
  );
  for (const s of segredos) expect(tudo).not.toContain(s);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CONTA_EMAIL_PEPPER", PEPPER);
  m.estourouLimite.mockReturnValue(false);
  m.getJwt.mockResolvedValue("jwt");
  m.requireUser.mockResolvedValue({ id: ID, email: EMAIL });
  m.lerConta.mockResolvedValue({ email: EMAIL, tenantId: "t1", isTenantAdmin: false });
  m.ehPlatformAdmin.mockResolvedValue(false);
  m.outroAdminAtivo.mockResolvedValue(true);
  m.signInEmail.mockResolvedValue({ ok: true, sessionToken: "sessao-x", user: { id: ID } });
  m.cancelarIdentidade.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

it('"use server": só as três actions são exportadas (helpers não viram endpoint)', async () => {
  const mod = await import("../actions");
  expect(Object.keys(mod).sort()).toEqual([
    "cancelarContaAction",
    "restaurarContaComTokenAction",
    "solicitarRestauracaoAction",
  ]);
});

describe("cancelarContaAction", () => {
  it("sucesso: confere a senha, anonimiza com o HMAC do e-mail e limpa os cookies", async () => {
    const r = await cancelarContaAction("senha-certa");

    expect(r).toEqual({ ok: true });
    expect(m.signInEmail).toHaveBeenCalledWith(EMAIL, "senha-certa");
    expect(m.cancelarIdentidade).toHaveBeenCalledWith(ID, emailHmac(EMAIL));
    const limpos = m.cookieSet.mock.calls.map(([nome, valor, opts]) => [nome, valor, opts.maxAge]);
    expect(limpos).toEqual(
      expect.arrayContaining([
        [APP_SESSION_COOKIE, "", 0],
        [APP_JWT_COOKIE, "", 0],
        // Mesmo conjunto que o middleware limpa no logout (limparCookiesDeSessao):
        // sobra a obra ativa de uma conta cancelada seria lixo no próximo login.
        [ACTIVE_OBRA_COOKIE, "", 0],
        [LAST_SEEN_COOKIE, "", 0],
      ])
    );
    semPiiNoLog(EMAIL, "senha-certa", PEPPER, emailHmac(EMAIL)!);
  });

  it("senha errada: recusa e não cancela", async () => {
    m.signInEmail.mockResolvedValue({ ok: false, status: 401, code: "INVALID", message: "" });

    expect(await cancelarContaAction("errada")).toEqual({ ok: false, error: "Senha incorreta." });
    expect(m.cancelarIdentidade).not.toHaveBeenCalled();
    expect(m.cookieSet).not.toHaveBeenCalled();
  });

  it("platform admin não cancela por aqui", async () => {
    m.ehPlatformAdmin.mockResolvedValue(true);

    expect(await cancelarContaAction("senha-certa")).toEqual({
      ok: false,
      error: "Administradores da plataforma não cancelam a conta por aqui.",
    });
    expect(m.cancelarIdentidade).not.toHaveBeenCalled();
  });

  it("único administrador que consegue entrar: recusa com a frase única (a mesma de rebaixar e bloquear, só o ato muda)", async () => {
    m.lerConta.mockResolvedValue({ email: EMAIL, tenantId: "t1", isTenantAdmin: true });
    m.outroAdminAtivo.mockResolvedValue(false);

    expect(await cancelarContaAction("senha-certa")).toEqual({ ok: false, error: fraseUltimoAdministrador("cancelar") });
    expect(fraseUltimoAdministrador("cancelar")).toContain("Promova outra pessoa a administrador");
    expect(m.outroAdminAtivo).toHaveBeenCalledWith("t1", ID);
    expect(m.cancelarIdentidade).not.toHaveBeenCalled();
    expect(m.signInEmail).not.toHaveBeenCalled();
  });

  it("dados do login ilegíveis e quem cancela é administrador: recusa com a frase do login, nada é cancelado", async () => {
    m.lerConta.mockResolvedValue({ email: EMAIL, tenantId: "t1", isTenantAdmin: true });
    m.outroAdminAtivo.mockRejectedValue(new LoginIndisponivelError());

    expect(await cancelarContaAction("senha-certa")).toEqual({ ok: false, error: FRASE_LOGIN_INDISPONIVEL });
    expect(m.cancelarIdentidade).not.toHaveBeenCalled();
    expect(m.cookieSet).not.toHaveBeenCalled();
  });

  it("quem NÃO é administrador cancela sem depender do login: a guarda nem é consultada", async () => {
    m.lerConta.mockResolvedValue({ email: EMAIL, tenantId: "t1", isTenantAdmin: false });
    m.outroAdminAtivo.mockRejectedValue(new LoginIndisponivelError());

    expect(await cancelarContaAction("senha-certa")).toEqual({ ok: true });
    expect(m.outroAdminAtivo).not.toHaveBeenCalled();
    expect(m.cancelarIdentidade).toHaveBeenCalled();
  });

  it("dados do login ilegíveis só na transação (guarda do banco): mesma frase do login, cookies intactos", async () => {
    m.lerConta.mockResolvedValue({ email: EMAIL, tenantId: "t1", isTenantAdmin: true });
    m.cancelarIdentidade.mockRejectedValue(new LoginIndisponivelError());

    expect(await cancelarContaAction("senha-certa")).toEqual({ ok: false, error: FRASE_LOGIN_INDISPONIVEL });
    expect(m.cookieSet).not.toHaveBeenCalled();
  });

  it("admin com outro admin ativo: cancela", async () => {
    m.lerConta.mockResolvedValue({ email: EMAIL, tenantId: "t1", isTenantAdmin: true });

    expect(await cancelarContaAction("senha-certa")).toEqual({ ok: true });
    expect(m.cancelarIdentidade).toHaveBeenCalled();
  });

  it("sem CONTA_EMAIL_PEPPER: falha fechada, loga só o nome do env", async () => {
    vi.stubEnv("CONTA_EMAIL_PEPPER", "");

    expect(await cancelarContaAction("senha-certa")).toEqual({
      ok: false,
      error: "Não foi possível cancelar agora.",
    });
    expect(m.signInEmail).not.toHaveBeenCalled();
    expect(m.cancelarIdentidade).not.toHaveBeenCalled();
    expect(JSON.stringify(m.logger.error.mock.calls)).toContain("CONTA_EMAIL_PEPPER");
    semPiiNoLog(EMAIL, "senha-certa");
  });

  it("rate limit por usuário", async () => {
    m.estourouLimite.mockReturnValue(true);

    const r = await cancelarContaAction("senha-certa");

    expect(r.ok).toBe(false);
    expect(m.estourouLimite).toHaveBeenCalledWith(`cancelar:${ID}`, 5, 15 * 60_000);
    expect(m.signInEmail).not.toHaveBeenCalled();
  });

  it("corrida: outro admin cancelou entre a guarda e a transação → mensagem do último admin, cookies intactos", async () => {
    m.lerConta.mockResolvedValue({ email: EMAIL, tenantId: "t1", isTenantAdmin: true });
    m.cancelarIdentidade.mockRejectedValue(new m.UltimoAdminError());

    expect(await cancelarContaAction("senha-certa")).toEqual({ ok: false, error: fraseUltimoAdministrador("cancelar") });
    expect(m.cookieSet).not.toHaveBeenCalled();
    expect(m.logger.error).not.toHaveBeenCalled();
  });

  it("falha no SQL: erro genérico, log só com o código (sem detalhe que traga o HMAC)", async () => {
    const err = Object.assign(new Error("duplicate key"), {
      code: "23505",
      detail: `Key (email_hmac)=(${emailHmac(EMAIL)}) already exists.`,
    });
    m.cancelarIdentidade.mockRejectedValue(err);

    expect(await cancelarContaAction("senha-certa")).toEqual({
      ok: false,
      error: "Não foi possível cancelar agora.",
    });
    expect(m.cookieSet).not.toHaveBeenCalled();
    expect(m.logger.error).toHaveBeenCalled();
    semPiiNoLog(EMAIL, emailHmac(EMAIL)!);
  });
});

describe("solicitarRestauracaoAction — anti-enumeração", () => {
  beforeEach(() => {
    m.contaCanceladaPorHmac.mockResolvedValue({ userId: ID });
    m.buscarUsuarioPorEmail.mockResolvedValue(null);
    m.prepararRestauracao.mockResolvedValue(true);
    m.emitirTokenSenha.mockResolvedValue("tok-restaura");
  });

  it("conta cancelada: confere, emite token de 1 h e envia o link ao e-mail digitado", async () => {
    expect(await solicitarRestauracaoAction(` ${EMAIL} `)).toEqual({ ok: true });

    expect(m.contaCanceladaPorHmac).toHaveBeenCalledWith(emailHmac(EMAIL));
    expect(m.prepararRestauracao).toHaveBeenCalledWith(ID, EMAIL);
    expect(m.emitirTokenSenha).toHaveBeenCalledWith(ID, 1);
    expect(m.notificarRestauracaoConta).toHaveBeenCalledWith({
      email: EMAIL,
      link: "https://app.test/restaurar-conta/nova?token=tok-restaura",
    });
    semPiiNoLog(EMAIL, "tok-restaura", PEPPER);
  });

  it("e-mail digitado com maiúsculas: HMAC, identidade e link usam minúsculas", async () => {
    expect(await solicitarRestauracaoAction("  Ana@X.COM ")).toEqual({ ok: true });

    expect(m.buscarUsuarioPorEmail).toHaveBeenCalledWith(EMAIL);
    expect(m.prepararRestauracao).toHaveBeenCalledWith(ID, EMAIL);
    expect(m.notificarRestauracaoConta).toHaveBeenCalledWith(
      expect.objectContaining({ email: EMAIL })
    );
  });

  it("sem conta cancelada: mesma resposta, nada enviado", async () => {
    m.contaCanceladaPorHmac.mockResolvedValue(null);

    expect(await solicitarRestauracaoAction(EMAIL)).toEqual({ ok: true });
    expect(m.prepararRestauracao).not.toHaveBeenCalled();
    expect(m.notificarRestauracaoConta).not.toHaveBeenCalled();
  });

  it("conta ativa com o mesmo e-mail: não prepara nem envia", async () => {
    m.buscarUsuarioPorEmail.mockResolvedValue({ id: "outro", email: EMAIL });

    expect(await solicitarRestauracaoAction(EMAIL)).toEqual({ ok: true });
    expect(m.prepararRestauracao).not.toHaveBeenCalled();
    expect(m.emitirTokenSenha).not.toHaveBeenCalled();
  });

  it("e-mail ocupado por outra identidade (prepararRestauracao false): não emite token", async () => {
    m.prepararRestauracao.mockResolvedValue(false);

    expect(await solicitarRestauracaoAction(EMAIL)).toEqual({ ok: true });
    expect(m.emitirTokenSenha).not.toHaveBeenCalled();
    expect(m.notificarRestauracaoConta).not.toHaveBeenCalled();
  });

  it("erro no banco: mesma resposta, log sem PII", async () => {
    m.contaCanceladaPorHmac.mockRejectedValue(Object.assign(new Error("x"), { code: "08006" }));

    expect(await solicitarRestauracaoAction(EMAIL)).toEqual({ ok: true });
    expect(m.logger.error).toHaveBeenCalled();
    semPiiNoLog(EMAIL, PEPPER, emailHmac(EMAIL)!);
  });

  it("sem pepper: mesma resposta, nada feito, log só com o nome do env", async () => {
    vi.stubEnv("CONTA_EMAIL_PEPPER", "");

    expect(await solicitarRestauracaoAction(EMAIL)).toEqual({ ok: true });
    expect(m.contaCanceladaPorHmac).not.toHaveBeenCalled();
    expect(JSON.stringify(m.logger.error.mock.calls)).toContain("CONTA_EMAIL_PEPPER");
    semPiiNoLog(EMAIL);
  });

  it("teto global (30/15 min) antes do limite por e-mail: mesma resposta, nem consulta a conta (T-191b)", async () => {
    m.estourouLimite.mockImplementation((chave: string) => chave === "restaurar:*");

    expect(await solicitarRestauracaoAction(EMAIL)).toEqual({ ok: true });
    expect(m.estourouLimite).toHaveBeenCalledWith("restaurar:*", 30, 15 * 60_000);
    expect(m.estourouLimite).toHaveBeenCalledTimes(1);
    expect(m.contaCanceladaPorHmac).not.toHaveBeenCalled();
    expect(m.notificarRestauracaoConta).not.toHaveBeenCalled();
  });

  it("e-mail inválido não consome o teto global", async () => {
    await solicitarRestauracaoAction("nao-e-email");
    expect(m.estourouLimite).not.toHaveBeenCalled();
  });

  it("rate limit por e-mail (3/15 min): mesma resposta", async () => {
    m.estourouLimite.mockImplementation((chave: string) => chave !== "restaurar:*");

    expect(await solicitarRestauracaoAction("Ana@X.com")).toEqual({ ok: true });
    expect(m.estourouLimite).toHaveBeenCalledWith(`restaurar:${EMAIL}`, 3, 15 * 60_000);
    expect(m.contaCanceladaPorHmac).not.toHaveBeenCalled();
  });

  it("e-mail inválido: pede um e-mail válido", async () => {
    expect(await solicitarRestauracaoAction("nao-e-email")).toEqual({
      ok: false,
      error: "Informe um e-mail válido.",
    });
  });
});

describe("restaurarContaComTokenAction", () => {
  beforeEach(() => {
    m.alvoDaRestauracao.mockResolvedValue({ userId: ID, emailHmac: emailHmac(EMAIL) });
    m.resetPassword.mockResolvedValue({ ok: true });
    m.reativarIdentidade.mockResolvedValue(undefined);
  });

  it("sucesso: define a senha, reativa com o nome e já entra", async () => {
    expect(await restaurarContaComTokenAction("tok", "nova-senha-123", "  Ana Souza ", EMAIL)).toEqual({
      ok: true,
    });

    expect(m.alvoDaRestauracao).toHaveBeenCalledWith("tok");
    expect(m.resetPassword).toHaveBeenCalledWith("tok", "nova-senha-123");
    expect(m.reativarIdentidade).toHaveBeenCalledWith(ID, EMAIL, "Ana Souza");
    expect(m.signInEmail).toHaveBeenCalledWith(EMAIL, "nova-senha-123");
    expect(m.cookieSet).toHaveBeenCalledWith(APP_SESSION_COOKIE, "sessao-x", expect.anything());
    semPiiNoLog(EMAIL, "nova-senha-123");
  });

  it("token inválido ou sem conta cancelada: link expirado, nada muda", async () => {
    m.alvoDaRestauracao.mockResolvedValue(null);

    expect(await restaurarContaComTokenAction("tok", "nova-senha-123", "Ana", EMAIL)).toEqual({
      ok: false,
      error: "Este link expirou ou já foi usado. Peça um novo.",
    });
    expect(m.resetPassword).not.toHaveBeenCalled();
    expect(m.reativarIdentidade).not.toHaveBeenCalled();
  });

  it("Auth recusa o reset: link expirado, não reativa", async () => {
    m.resetPassword.mockResolvedValue({ ok: false, status: 400, code: "INVALID_TOKEN", message: "" });

    const r = await restaurarContaComTokenAction("tok", "nova-senha-123", "Ana", EMAIL);

    expect(r).toEqual({ ok: false, error: "Este link expirou ou já foi usado. Peça um novo." });
    expect(m.reativarIdentidade).not.toHaveBeenCalled();
  });

  it("senha curta, nome inválido e token vazio são recusados antes de tocar no token", async () => {
    expect((await restaurarContaComTokenAction("tok", "curta", "Ana", EMAIL)).ok).toBe(false);
    expect((await restaurarContaComTokenAction("tok", "nova-senha-123", " A ", EMAIL)).ok).toBe(false);
    expect((await restaurarContaComTokenAction("tok", "nova-senha-123", "x".repeat(121), EMAIL)).ok).toBe(false);
    expect((await restaurarContaComTokenAction("", "nova-senha-123", "Ana", EMAIL)).ok).toBe(false);
    expect(await restaurarContaComTokenAction("tok", "nova-senha-123", "Ana", "nao-e-email")).toEqual({
      ok: false,
      error: "Informe o e-mail da conta.",
    });
    expect(m.alvoDaRestauracao).not.toHaveBeenCalled();
  });

  it("e-mail digitado não é o da conta cancelada (HMAC não bate): link expirado genérico, token intacto (T-191c)", async () => {
    const r = await restaurarContaComTokenAction("tok", "nova-senha-123", "Ana", "OUTRO@x.com");

    expect(r).toEqual({ ok: false, error: "Este link expirou ou já foi usado. Peça um novo." });
    expect(m.resetPassword).not.toHaveBeenCalled();
    expect(m.reativarIdentidade).not.toHaveBeenCalled();
    expect(m.signInEmail).not.toHaveBeenCalled();
    semPiiNoLog("outro@x.com", "OUTRO@x.com", PEPPER, emailHmac(EMAIL)!);
  });

  it("e-mail com maiúsculas e espaços: aceita se o HMAC do minúsculo bate; grava e entra em minúsculas", async () => {
    expect(await restaurarContaComTokenAction("tok", "nova-senha-123", "Ana", "  Ana@X.com ")).toEqual({
      ok: true,
    });

    expect(m.reativarIdentidade).toHaveBeenCalledWith(ID, EMAIL, "Ana");
    expect(m.signInEmail).toHaveBeenCalledWith(EMAIL, "nova-senha-123");
  });

  it("sem pepper: falha fechada antes do reset, log só com o nome do env", async () => {
    vi.stubEnv("CONTA_EMAIL_PEPPER", "");

    const r = await restaurarContaComTokenAction("tok", "nova-senha-123", "Ana", EMAIL);

    expect(r.ok).toBe(false);
    expect(m.resetPassword).not.toHaveBeenCalled();
    expect(JSON.stringify(m.logger.error.mock.calls)).toContain("CONTA_EMAIL_PEPPER");
    semPiiNoLog(EMAIL);
  });

  it("e-mail tomado por outra identidade na reativação (email_em_uso): erro genérico, não entra", async () => {
    m.reativarIdentidade.mockRejectedValue(new Error("email_em_uso"));

    const r = await restaurarContaComTokenAction("tok", "nova-senha-123", "Ana", EMAIL);

    expect(r).toEqual({ ok: false, error: "Não foi possível restaurar a conta agora. Tente novamente." });
    expect(m.signInEmail).not.toHaveBeenCalled();
    semPiiNoLog(EMAIL);
  });

  it("falha ao reativar: erro genérico, log sem PII", async () => {
    m.reativarIdentidade.mockRejectedValue(Object.assign(new Error("x"), { code: "23505", detail: EMAIL }));

    const r = await restaurarContaComTokenAction("tok", "nova-senha-123", "Ana", EMAIL);

    expect(r.ok).toBe(false);
    expect(m.signInEmail).not.toHaveBeenCalled();
    semPiiNoLog(EMAIL, "nova-senha-123");
  });
});
