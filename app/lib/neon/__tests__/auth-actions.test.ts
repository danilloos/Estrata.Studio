import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  sqlRows: [] as unknown[],
  sqlCalls: [] as { texto: string; values: unknown[] }[],
  changePassword: vi.fn(),
  resetPassword: vi.fn(),
  signInEmail: vi.fn(),
  getSessionUser: vi.fn(),
  getJwt: vi.fn().mockResolvedValue("jwt"),
  notificarSenhaAlterada: vi.fn().mockResolvedValue(undefined),
  clearObra: vi.fn(),
  clearCliente: vi.fn(),
  sqlThrows: null as Error | null,
  bloqueada: vi.fn().mockResolvedValue(false),
  buscarUsuario: vi.fn(),
  emitirToken: vi.fn(),
  gravarAceite: vi.fn().mockResolvedValue(true),
  operador: vi.fn().mockReturnValue(true),
}));

vi.mock("../tentativas", () => ({
  tentativaBloqueada: m.bloqueada,
  ipDoCliente: async () => "200.1.1.1",
}));
// A espera crescente por e-mail (0188) tem teste próprio (auth-actions.espera.test.ts); aqui fica fora para não
// somar chamadas ao banco simulado que estes testes contam.
vi.mock("../espera-login", () => ({
  esperaLoginRestanteS: async () => 0,
  registrarFalhaDeSenha: async () => 0,
  registrarSucessoDeLogin: async () => undefined,
  zerarEsperaDaConta: async () => undefined,
  fraseDeEspera: () => "",
}));
vi.mock("../usuarios", () => ({
  RECUPERACAO_TTL_HORAS: 1,
  buscarUsuarioPorEmail: m.buscarUsuario,
  emitirTokenSenha: m.emitirToken,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: m.cookieGet, set: m.cookieSet }),
}));
vi.mock("@/lib/auth", () => ({ clearActiveObraId: m.clearObra }));
vi.mock("@/lib/lgpd/aceite", () => ({ gravarAceiteTermos: m.gravarAceite }));
vi.mock("@/lib/instalacao/servidor", () => ({
  operadorConfigurado: m.operador,
  MSG_OPERADOR_NAO_CONFIGURADO: "operador não configurado",
}));
vi.mock("@/lib/platform/cliente_cookie", () => ({ clearClienteAssumido: m.clearCliente }));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => async (strings: TemplateStringsArray, ...values: unknown[]) => {
    m.sqlCalls.push({ texto: strings.join("?"), values });
    if (m.sqlThrows) throw m.sqlThrows;
    return m.sqlRows;
  },
}));
vi.mock("@/lib/notifications/templates", () => ({
  notificarRecuperacaoSenha: vi.fn(),
  notificarSenhaAlterada: m.notificarSenhaAlterada,
}));
vi.mock("../auth-client", () => ({
  changePassword: m.changePassword,
  resetPassword: m.resetPassword,
  signInEmail: m.signInEmail,
  getSessionUser: m.getSessionUser,
  getJwt: m.getJwt,
}));

import {
  definirSenhaComTokenAction,
  entrarAction,
  linkSenhaValidoAction,
  solicitarRecuperacaoAction,
  trocarSenhaAction,
} from "../auth-actions";

beforeEach(() => {
  vi.clearAllMocks();
  m.sqlCalls.length = 0;
  m.cookieGet.mockReturnValue({ value: "sessao-antiga" });
  m.bloqueada.mockResolvedValue(false);
});

describe("trocarSenhaAction — aviso de senha alterada", () => {
  it("T-224 F3: bloqueada por tentativas, nem chega a trocar a senha", async () => {
    m.bloqueada.mockResolvedValue(true);

    const r = await trocarSenhaAction("atual-123", "nova-senha-123");

    expect(r.ok).toBe(false);
    expect(m.changePassword).not.toHaveBeenCalled();
  });

  it("avisa pelo e-mail da sessão nova depois de trocar", async () => {
    m.changePassword.mockResolvedValue({ ok: true, novaSessao: "sessao-nova" });
    m.getSessionUser.mockResolvedValue({ id: "u1", email: "ana@x.com" });

    const r = await trocarSenhaAction("atual-123", "nova-senha-123");

    expect(r).toEqual({ ok: true });
    expect(m.getSessionUser).toHaveBeenCalledWith("sessao-nova");
    expect(m.notificarSenhaAlterada).toHaveBeenCalledWith({ email: "ana@x.com" });
  });

  it("senha atual errada: nada de aviso", async () => {
    m.changePassword.mockResolvedValue({ ok: false, status: 400, code: "INVALID_PASSWORD" });

    const r = await trocarSenhaAction("errada", "nova-senha-123");

    expect(r).toEqual({ ok: false, error: "Senha atual incorreta." });
    expect(m.notificarSenhaAlterada).not.toHaveBeenCalled();
  });

  it("sessão sem e-mail não derruba a troca", async () => {
    m.changePassword.mockResolvedValue({ ok: true, novaSessao: null });
    m.getSessionUser.mockRejectedValue(new Error("rede"));

    const r = await trocarSenhaAction("atual-123", "nova-senha-123");

    expect(r).toEqual({ ok: true });
    expect(m.getSessionUser).toHaveBeenCalledWith("sessao-antiga");
    expect(m.notificarSenhaAlterada).not.toHaveBeenCalled();
  });
});

describe("linkSenhaValidoAction (P-11) — confere o token sem consumi-lo", () => {
  it("token vigente → true; só lê (select), nunca chama resetPassword", async () => {
    m.sqlRows = [{ ok: 1 }];
    expect(await linkSenhaValidoAction("tok")).toBe(true);
    expect(m.sqlCalls[0].texto).toMatch(/select/i);
    expect(m.sqlCalls[0].values).toContain("reset-password:tok");
    expect(m.resetPassword).not.toHaveBeenCalled();
  });

  it("token usado, vencido ou inventado → false", async () => {
    m.sqlRows = [];
    expect(await linkSenhaValidoAction("tok")).toBe(false);
  });

  it("token vazio → false, sem consultar o banco", async () => {
    expect(await linkSenhaValidoAction("")).toBe(false);
    expect(m.sqlCalls).toHaveLength(0);
  });
});

describe("definirSenhaComTokenAction — aviso de senha alterada", () => {
  beforeEach(() => {
    m.resetPassword.mockResolvedValue({ ok: true });
    m.signInEmail.mockResolvedValue({ ok: true, sessionToken: "s" });
  });

  it("recuperação (conta já tinha senha): avisa", async () => {
    m.sqlRows = [{ email: "ana@x.com", tinha_senha: true }];

    expect(await definirSenhaComTokenAction("tok", "nova-senha-123")).toEqual({ ok: true });
    expect(m.notificarSenhaAlterada).toHaveBeenCalledWith({ email: "ana@x.com" });
  });

  it("convite (primeira senha): não avisa e grava o aceite do usuário", async () => {
    m.sqlRows = [{ id: "u-novo", email: "novo@x.com", tinha_senha: false }];

    expect(await definirSenhaComTokenAction("tok", "nova-senha-123", { politica: true, maior18: true })).toEqual({ ok: true });
    expect(m.notificarSenhaAlterada).not.toHaveBeenCalled();
    expect(m.gravarAceite).toHaveBeenCalledWith("u-novo");
  });

  it("T-259: convite sem as duas caixas é recusado no servidor, sem gastar o token", async () => {
    m.sqlRows = [{ id: "u-novo", email: "novo@x.com", tinha_senha: false }];

    for (const aceite of [undefined, { politica: true, maior18: false }, { politica: false, maior18: true }]) {
      const r = await definirSenhaComTokenAction("tok", "nova-senha-123", aceite);
      expect(r.ok).toBe(false);
    }
    expect(m.gravarAceite).not.toHaveBeenCalled();
    expect(m.resetPassword).not.toHaveBeenCalled();
  });

  it("sem operador configurado: o convite é recusado antes de gastar o token, sem gravar aceite", async () => {
    m.sqlRows = [{ id: "u-novo", email: "novo@x.com", tinha_senha: false }];
    m.operador.mockReturnValueOnce(false);

    const r = await definirSenhaComTokenAction("tok", "nova-senha-123", { politica: true, maior18: true });
    expect(r).toEqual({ ok: false, error: "operador não configurado" });
    expect(m.gravarAceite).not.toHaveBeenCalled();
    expect(m.resetPassword).not.toHaveBeenCalled();
  });

  it("T-259: aceite não gravado interrompe o convite antes de trocar a senha", async () => {
    m.sqlRows = [{ id: "u-novo", email: "novo@x.com", tinha_senha: false }];
    m.gravarAceite.mockResolvedValueOnce(false);

    const r = await definirSenhaComTokenAction("tok", "nova-senha-123", { politica: true, maior18: true });
    expect(r.ok).toBe(false);
    expect(m.resetPassword).not.toHaveBeenCalled();
  });

  it("F7: senha longa demais diz o limite (e não 'link expirou'), sem gastar o token", async () => {
    m.sqlRows = [{ id: "u1", email: "ana@x.com", tinha_senha: true }];
    const r = await definirSenhaComTokenAction("tok", "a".repeat(5000));
    expect(r).toEqual({ ok: false, error: "Use no máximo 128 caracteres." });
    expect(m.resetPassword).not.toHaveBeenCalled();
  });

  it("F7: se o provedor recusar por tamanho (PASSWORD_TOO_LONG), a mensagem também é a do limite", async () => {
    m.sqlRows = [{ id: "u1", email: "ana@x.com", tinha_senha: true }];
    m.resetPassword.mockResolvedValueOnce({ ok: false, code: "PASSWORD_TOO_LONG", status: 400 });
    const r = await definirSenhaComTokenAction("tok", "a".repeat(100));
    expect(r).toEqual({ ok: false, error: "Use no máximo 128 caracteres." });
  });

  it("F7: trocar senha com senha longa demais diz o limite", async () => {
    const r = await trocarSenhaAction("atual-123", "a".repeat(5000));
    expect(r).toEqual({ ok: false, error: "Use no máximo 128 caracteres." });
    expect(m.changePassword).not.toHaveBeenCalled();
  });

  it("T-259: recuperação (já tinha senha) não pede nem grava aceite", async () => {
    m.sqlRows = [{ id: "u1", email: "ana@x.com", tinha_senha: true }];

    expect(await definirSenhaComTokenAction("tok", "nova-senha-123")).toEqual({ ok: true });
    expect(m.gravarAceite).not.toHaveBeenCalled();
  });

  it("reset recusado pelo Auth: não avisa", async () => {
    m.sqlRows = [{ email: "ana@x.com", tinha_senha: true }];
    m.resetPassword.mockResolvedValue({ ok: false, status: 400, code: "INVALID_TOKEN" });

    const r = await definirSenhaComTokenAction("tok", "nova-senha-123");

    expect(r.ok).toBe(false);
    expect(m.notificarSenhaAlterada).not.toHaveBeenCalled();
  });
});

describe("T-209b entrarAction — escolha de cliente do Master Admin", () => {
  beforeEach(() => {
    m.sqlRows = [];
    m.signInEmail.mockResolvedValue({ ok: true, sessionToken: "tok", user: { id: "u1", email: "m@vdc.test" } });
  });

  it("Master Admin: apaga o cookie do cliente e a obra DESTE navegador e pede a escolha — sem escrever no banco", async () => {
    m.sqlRows = [{ ok: 1 }];

    expect(await entrarAction("m@vdc.test", "senha-ok")).toEqual({ ok: true, escolherCliente: true });
    expect(m.clearObra).toHaveBeenCalledOnce();
    expect(m.clearCliente).toHaveBeenCalledOnce();
    expect(m.getSessionUser).not.toHaveBeenCalled(); // o id vem do próprio sign-in
    // só lê `platform_admin` pelo id do sign-in; nenhuma escrita (o cliente assumido não vive mais no banco)
    expect(m.sqlCalls).toHaveLength(1);
    expect(m.sqlCalls[0].texto).toMatch(/select .* from public\.platform_admin where id = \?/);
    expect(m.sqlCalls[0].values).toEqual(["u1"]);
    expect(m.sqlCalls.some((c) => /\b(update|insert|delete)\b/i.test(c.texto))).toBe(false);
  });

  it("usuário comum: escolherCliente = false, a obra fica e o cookie do cliente é apagado de qualquer forma", async () => {
    m.sqlRows = [];

    expect(await entrarAction("m@vdc.test", "senha-ok")).toEqual({ ok: true, escolherCliente: false });
    expect(m.clearObra).not.toHaveBeenCalled();
    expect(m.clearCliente).toHaveBeenCalledOnce(); // D2: todo login começa sem cliente assumido
  });

  it("leitura do perfil falha: o cookie do cliente ainda é apagado (D2), sem derrubar o login", async () => {
    m.sqlRows = [];
    const falha = new Error("db");
    m.sqlCalls.length = 0;
    m.sqlThrows = falha;

    expect(await entrarAction("m@vdc.test", "senha-ok")).toEqual({ ok: true, escolherCliente: false });
    expect(m.clearCliente).toHaveBeenCalledOnce();
    m.sqlThrows = null;
  });

  it("falha ao apagar o cookie não derruba o login", async () => {
    m.clearCliente.mockRejectedValueOnce(new Error("cookie"));
    m.sqlRows = [];

    expect(await entrarAction("m@vdc.test", "senha-ok")).toEqual({ ok: true, escolherCliente: false });
  });

  it("sign-in sem usuário na resposta não derruba o login e não toca o banco", async () => {
    m.signInEmail.mockResolvedValue({ ok: true, sessionToken: "tok" });

    expect(await entrarAction("m@vdc.test", "senha-ok")).toEqual({ ok: true, escolherCliente: false });
    expect(m.sqlCalls).toHaveLength(0);
  });

  it("falha ao limpar não derruba o login", async () => {
    m.clearObra.mockRejectedValueOnce(new Error("cookie"));
    m.sqlRows = [{ ok: 1 }];

    expect(await entrarAction("m@vdc.test", "senha-ok")).toEqual({ ok: true, escolherCliente: false });
  });

  it("credencial errada continua recusada e não consulta o perfil", async () => {
    m.signInEmail.mockResolvedValue({ ok: false, status: 401, code: "INVALID" });

    expect(await entrarAction("z@cli.test", "errada")).toEqual({ ok: false, error: "E-mail ou senha incorretos." });
    expect(m.sqlCalls).toHaveLength(0);
  });
});

describe("T-214 C-01 entrarAction — limite por e-mail, por IP e global no banco", () => {
  it("conta as 3 chaves e recusa sem chamar o Auth quando alguma estoura", async () => {
    m.bloqueada.mockResolvedValue(true);

    const r = await entrarAction("Ana@X.com", "qualquer");

    expect(r).toEqual({ ok: false, error: "Muitas tentativas. Aguarde um minuto e tente de novo." });
    expect(m.signInEmail).not.toHaveBeenCalled();
    const chaves = m.bloqueada.mock.calls[0][0].map((x: { chave: string }) => x.chave);
    expect(chaves).toEqual(["login:ana@x.com", "login-ip:200.1.1.1", "login-global"]);
  });
});

describe("T-214 C-02 definirSenhaComTokenAction — derruba as outras sessões", () => {
  it("apaga as sessões do usuário antes de abrir a nova", async () => {
    m.sqlRows = [{ id: "u9", email: "ana@x.com", tinha_senha: true }];
    m.resetPassword.mockResolvedValue({ ok: true });
    m.signInEmail.mockResolvedValue({ ok: true, sessionToken: "s" });

    expect(await definirSenhaComTokenAction("tok", "nova-senha-123")).toEqual({ ok: true });

    const del = m.sqlCalls.find((c) => /delete from neon_auth\.session/.test(c.texto));
    expect(del?.values).toEqual(["u9"]);
    expect(m.sqlCalls.indexOf(del!)).toBeGreaterThan(0);
  });

  it("reset recusado: não apaga sessão nenhuma", async () => {
    m.sqlRows = [{ id: "u9", email: "ana@x.com", tinha_senha: true }];
    m.resetPassword.mockResolvedValue({ ok: false, status: 400, code: "INVALID_TOKEN" });

    await definirSenhaComTokenAction("tok", "nova-senha-123");

    expect(m.sqlCalls.some((c) => /delete from neon_auth\.session/.test(c.texto))).toBe(false);
  });
});

describe("T-214 C-03 solicitarRecuperacaoAction — teto global e mesmo tempo de resposta", () => {
  it("responde sem esperar a busca da conta (tempo igual para conta existente e inexistente)", async () => {
    m.buscarUsuario.mockReturnValue(new Promise(() => {}));

    expect(await solicitarRecuperacaoAction("ana@x.com")).toEqual({ ok: true });
    expect(m.buscarUsuario).toHaveBeenCalledWith("ana@x.com");
  });

  it("limite estourado: responde ok e não procura a conta", async () => {
    m.bloqueada.mockResolvedValue(true);

    expect(await solicitarRecuperacaoAction("ana@x.com")).toEqual({ ok: true });
    expect(m.buscarUsuario).not.toHaveBeenCalled();
    const chaves = m.bloqueada.mock.calls[0][0].map((x: { chave: string }) => x.chave);
    expect(chaves).toEqual(["recuperar:ana@x.com", "recuperar-ip:200.1.1.1", "recuperar-global"]);
  });
});

describe("T-273 S-79 — só a regra global é alarme", () => {
  it("login: login-global tem soAlarme; e-mail e IP continuam bloqueando", async () => {
    await entrarAction("ana@x.com", "qualquer");
    const regras = m.bloqueada.mock.calls[0][0] as { chave: string; soAlarme?: boolean }[];
    expect(regras.map((r) => [r.chave, r.soAlarme === true])).toEqual([
      ["login:ana@x.com", false],
      ["login-ip:200.1.1.1", false],
      ["login-global", true],
    ]);
  });

  it("recuperação: recuperar-global tem soAlarme; e-mail e IP continuam bloqueando", async () => {
    await solicitarRecuperacaoAction("ana@x.com");
    const regras = m.bloqueada.mock.calls[0][0] as { chave: string; soAlarme?: boolean }[];
    expect(regras.map((r) => [r.chave, r.soAlarme === true])).toEqual([
      ["recuperar:ana@x.com", false],
      ["recuperar-ip:200.1.1.1", false],
      ["recuperar-global", true],
    ]);
  });
});

// T-273, DECISÃO-108: só a regra por IP carrega `ip` (vai ao log no bloqueio); e-mail e global não.
describe("T-273 DECISÃO-108 — campo ip só nas regras por IP", () => {
  it("login: ip só em login-ip", async () => {
    await entrarAction("ana@x.com", "qualquer");
    const regras = m.bloqueada.mock.calls[0][0] as { chave: string; ip?: string }[];
    expect(regras.map((r) => [r.chave, r.ip])).toEqual([
      ["login:ana@x.com", undefined],
      ["login-ip:200.1.1.1", "200.1.1.1"],
      ["login-global", undefined],
    ]);
  });

  it("recuperação: ip só em recuperar-ip", async () => {
    await solicitarRecuperacaoAction("ana@x.com");
    const regras = m.bloqueada.mock.calls[0][0] as { chave: string; ip?: string }[];
    expect(regras.map((r) => [r.chave, r.ip])).toEqual([
      ["recuperar:ana@x.com", undefined],
      ["recuperar-ip:200.1.1.1", "200.1.1.1"],
      ["recuperar-global", undefined],
    ]);
  });
});
