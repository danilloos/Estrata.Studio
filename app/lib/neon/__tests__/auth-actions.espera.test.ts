import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Espera crescente por conta e lugar (migration 0188) e login com o serviço de login fora do ar, vistos pela action.
 * Regras: a espera vale para o par (e-mail, IP de quem chama); durante a espera a senha NÃO é conferida (o serviço de
 * login nem é chamado); senha errada soma uma falha daquele par; entrar registra o lugar e zera o par; troca e
 * redefinição de senha zeram a conta toda; "esqueci a senha" e a redefinição nunca são barradas pela espera;
 * serviço de login fora do ar não conta como senha errada.
 */

const m = vi.hoisted(() => ({
  signInEmail: vi.fn(),
  resetPassword: vi.fn(),
  changePassword: vi.fn(),
  getSessionUser: vi.fn(),
  gravarSessao: vi.fn().mockResolvedValue(undefined),
  bloqueada: vi.fn().mockResolvedValue(false),
  restante: vi.fn().mockResolvedValue(0),
  falha: vi.fn().mockResolvedValue(0),
  sucesso: vi.fn().mockResolvedValue(undefined),
  zerar: vi.fn().mockResolvedValue(undefined),
  buscarUsuario: vi.fn(),
  emitirToken: vi.fn(),
  sqlRows: [] as unknown[],
  error: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("../tentativas", () => ({ tentativaBloqueada: m.bloqueada, ipDoCliente: async () => "200.1.1.1" }));
vi.mock("../espera-login", async () => {
  const real = await vi.importActual<typeof import("../espera-login")>("../espera-login");
  return {
    ...real,
    esperaLoginRestanteS: m.restante,
    registrarFalhaDeSenha: m.falha,
    registrarSucessoDeLogin: m.sucesso,
    zerarEsperaDaConta: m.zerar,
  };
});
vi.mock("../usuarios", () => ({
  RECUPERACAO_TTL_HORAS: 1,
  buscarUsuarioPorEmail: m.buscarUsuario,
  emitirTokenSenha: m.emitirToken,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "sessao-antiga" }), set: vi.fn() }) }));
vi.mock("@/lib/auth", () => ({ clearActiveObraId: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: m.error, info: vi.fn() } }));
vi.mock("@/lib/lgpd/aceite", () => ({ gravarAceiteTermos: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/instalacao/servidor", () => ({ operadorConfigurado: () => true, MSG_OPERADOR_NAO_CONFIGURADO: "x" }));
vi.mock("@/lib/platform/cliente_cookie", () => ({ clearClienteAssumido: vi.fn() }));
vi.mock("@/lib/supabase-admin", () => ({ adminSql: () => async () => m.sqlRows }));
vi.mock("@/lib/notifications/templates", () => ({
  notificarRecuperacaoSenha: vi.fn(),
  notificarSenhaAlterada: vi.fn(),
}));
vi.mock("../auth-client", () => ({
  changePassword: m.changePassword,
  resetPassword: m.resetPassword,
  signInEmail: m.signInEmail,
  getSessionUser: m.getSessionUser,
}));
vi.mock("../gravar-sessao", () => ({ gravarSessao: m.gravarSessao }));

import {
  definirSenhaComTokenAction,
  entrarAction,
  solicitarRecuperacaoAction,
  trocarSenhaAction,
} from "../auth-actions";

const SENHA_ERRADA = { ok: false, status: 401, code: "INVALID_EMAIL_OR_PASSWORD", message: "x" };

beforeEach(() => {
  vi.clearAllMocks();
  m.bloqueada.mockResolvedValue(false);
  m.restante.mockResolvedValue(0);
  m.falha.mockResolvedValue(0);
  m.zerar.mockResolvedValue(undefined);
  m.sqlRows = [];
});

describe("entrarAction — espera crescente", () => {
  it("durante a espera NÃO confere a senha: o serviço de login nem é chamado, e a espera não cresce", async () => {
    m.restante.mockResolvedValue(5);

    const r = await entrarAction("Ana@Exemplo.com.br", "senha-certa");

    expect(r).toEqual({ ok: false, error: "Muitas tentativas. Tente de novo em 5 segundos.", esperaS: 5 });
    expect(m.signInEmail).not.toHaveBeenCalled();
    expect(m.falha).not.toHaveBeenCalled();
    // a espera é do par (e-mail, lugar): o IP de quem chama vai junto
    expect(m.restante).toHaveBeenCalledWith("ana@exemplo.com.br", "200.1.1.1");
  });

  it("espera em minutos, arredondada para cima, sem número de tentativas na frase", async () => {
    m.restante.mockResolvedValue(61);
    const r = await entrarAction("ana@exemplo.com.br", "x");
    expect(r).toMatchObject({ ok: false, error: "Muitas tentativas. Tente de novo em 2 minutos.", esperaS: 61 });
    expect(JSON.stringify(r)).not.toMatch(/tentativas? restantes?|de \d+ tentativas/i);
  });

  it("limite comum dos lugares desconhecidos cheio (espera de até 1 hora): recusa sem conferir a senha, com a mesma mensagem", async () => {
    m.restante.mockResolvedValue(3000);

    const r = await entrarAction("ana@exemplo.com.br", "senha-certa");

    expect(r).toEqual({ ok: false, error: "Muitas tentativas. Tente de novo em 50 minutos.", esperaS: 3000 });
    expect(m.signInEmail).not.toHaveBeenCalled();
    expect(m.falha).not.toHaveBeenCalled(); // a recusa pela espera não gasta o limite
    expect(JSON.stringify(r)).not.toMatch(/caut|limite|lugar|origem|hora/i);
  });

  it("senha errada: soma uma falha para o e-mail (em minúsculas) e mantém a frase de sempre quando ainda não há espera", async () => {
    m.signInEmail.mockResolvedValue(SENHA_ERRADA);
    m.falha.mockResolvedValue(0);

    const r = await entrarAction("Ana@Exemplo.com.br", "errada");

    expect(r).toEqual({ ok: false, error: "E-mail ou senha incorretos." });
    expect(m.falha).toHaveBeenCalledWith("ana@exemplo.com.br", "200.1.1.1");
  });

  it("senha errada que dispara a espera: mesma frase de sempre mais o tempo, e o tempo vai à tela", async () => {
    m.signInEmail.mockResolvedValue(SENHA_ERRADA);
    m.falha.mockResolvedValue(15);

    const r = await entrarAction("ana@exemplo.com.br", "errada");

    expect(r).toEqual({ ok: false, error: "E-mail ou senha incorretos. Tente de novo em 15 segundos.", esperaS: 15 });
  });

  it("e-mail inexistente e e-mail cadastrado recebem exatamente a mesma resposta", async () => {
    m.signInEmail.mockResolvedValue(SENHA_ERRADA);
    m.falha.mockResolvedValue(30);

    const a = await entrarAction("cadastrado@exemplo.com.br", "errada");
    const b = await entrarAction("naoexiste@exemplo.com.br", "errada");

    expect(a).toEqual(b);
  });

  it("entrou: registra o lugar como conhecido e zera o par (e-mail, lugar); não soma falha nem zera a conta toda", async () => {
    m.signInEmail.mockResolvedValue({ ok: true, sessionToken: "t", user: { id: "u1", email: "ana@exemplo.com.br" } });

    const r = await entrarAction("Ana@Exemplo.com.br", "certa");

    expect(r).toMatchObject({ ok: true });
    expect(m.sucesso).toHaveBeenCalledWith("ana@exemplo.com.br", "200.1.1.1");
    expect(m.falha).not.toHaveBeenCalled();
    expect(m.zerar).not.toHaveBeenCalled();
  });

  it("modo cauteloso é invisível: a resposta é a mesma frase e o mesmo formato, o que muda é só o tempo", async () => {
    m.signInEmail.mockResolvedValue(SENHA_ERRADA);
    m.falha.mockResolvedValue(900);

    const r = await entrarAction("ana@exemplo.com.br", "errada");

    expect(r).toEqual({ ok: false, error: "E-mail ou senha incorretos. Tente de novo em 15 minutos.", esperaS: 900 });
    expect(JSON.stringify(r)).not.toMatch(/caut|conta|lugar|origem|suspeit/i);
  });

  it("acesso bloqueado pelo administrador (403) não é senha errada: não soma falha", async () => {
    m.signInEmail.mockResolvedValue({ ok: false, status: 403, code: "BANNED_USER", message: "x" });

    const r = await entrarAction("ana@exemplo.com.br", "certa");

    expect(r).toEqual({ ok: false, error: "Seu acesso está bloqueado. Fale com o administrador." });
    expect(m.falha).not.toHaveBeenCalled();
  });

  it("limite por minuto (que já existia) continua antes de tudo e não consulta a espera", async () => {
    m.bloqueada.mockResolvedValue(true);

    const r = await entrarAction("ana@exemplo.com.br", "x");

    expect(r.ok).toBe(false);
    expect(m.signInEmail).not.toHaveBeenCalled();
    expect(m.restante).not.toHaveBeenCalled();
  });
});

describe("entrarAction — serviço de login fora do ar (não é senha errada)", () => {
  const MSG = "O serviço de login está indisponível por instantes. Tente de novo em alguns segundos.";

  it("conexão recusada (exceção): mensagem de indisponibilidade, sem lançar e sem somar falha", async () => {
    m.signInEmail.mockRejectedValue(new TypeError("fetch failed"));

    const r = await entrarAction("ana@exemplo.com.br", "certa");

    expect(r).toEqual({ ok: false, error: MSG });
    expect(m.falha).not.toHaveBeenCalled();
    expect(m.sucesso).not.toHaveBeenCalled();
    expect(m.zerar).not.toHaveBeenCalled();
  });

  it.each([500, 502, 503, 504])("resposta %i do serviço de login: mesma mensagem, sem somar falha", async (status) => {
    m.signInEmail.mockResolvedValue({ ok: false, status, code: `HTTP_${status}`, message: "x" });

    const r = await entrarAction("ana@exemplo.com.br", "certa");

    expect(r).toEqual({ ok: false, error: MSG });
    expect(m.falha).not.toHaveBeenCalled();
  });
});

describe("recuperar e redefinir senha — nunca barrados pela espera, e concluir zera", () => {
  it("'esqueci a senha' com e-mail em espera segue o fluxo de sempre (não consulta a espera)", async () => {
    m.restante.mockResolvedValue(900);
    m.buscarUsuario.mockResolvedValue(null);

    const r = await solicitarRecuperacaoAction("ana@exemplo.com.br");

    expect(r).toEqual({ ok: true });
    expect(m.restante).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(m.buscarUsuario).toHaveBeenCalledWith("ana@exemplo.com.br"));
  });

  it("redefinir com o link: com a espera no teto a redefinição acontece e a conta toda (todos os lugares e o modo cauteloso) é zerada", async () => {
    m.restante.mockResolvedValue(900);
    m.sqlRows = [{ id: "u1", email: "Ana@exemplo.com.br", tinha_senha: true }];
    m.resetPassword.mockResolvedValue({ ok: true });
    m.signInEmail.mockResolvedValue({ ok: true, sessionToken: "s" });

    const r = await definirSenhaComTokenAction("tok", "nova-senha-123");

    expect(r).toEqual({ ok: true });
    expect(m.restante).not.toHaveBeenCalled();
    // `zerarEsperaDaConta` normaliza (minúsculas, sem espaços) por dentro; aqui só importa o e-mail certo.
    expect(m.zerar).toHaveBeenCalledWith("Ana@exemplo.com.br");
    expect(m.sucesso).not.toHaveBeenCalled();
  });

  it("redefinição que o serviço de login recusa NÃO zera a espera", async () => {
    m.sqlRows = [{ id: "u1", email: "ana@exemplo.com.br", tinha_senha: true }];
    m.resetPassword.mockResolvedValue({ ok: false, status: 400, code: "INVALID_TOKEN" });

    const r = await definirSenhaComTokenAction("tok", "nova-senha-123");

    expect(r.ok).toBe(false);
    expect(m.zerar).not.toHaveBeenCalled();
  });

  it("trocar a senha logado: concluída, zera a espera do e-mail da sessão", async () => {
    m.changePassword.mockResolvedValue({ ok: true, novaSessao: "nova" });
    m.getSessionUser.mockResolvedValue({ id: "u1", email: "Ana@exemplo.com.br" });

    const r = await trocarSenhaAction("atual-123", "nova-senha-123");

    expect(r).toEqual({ ok: true });
    expect(m.zerar).toHaveBeenCalledWith("Ana@exemplo.com.br");
  });

  it("trocar a senha logado: senha atual errada NÃO zera", async () => {
    m.changePassword.mockResolvedValue({ ok: false, status: 400, code: "INVALID_PASSWORD" });

    await trocarSenhaAction("errada", "nova-senha-123");

    expect(m.zerar).not.toHaveBeenCalled();
  });
});
