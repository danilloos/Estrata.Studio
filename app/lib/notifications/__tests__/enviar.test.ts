import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const smtp = vi.hoisted(() => ({ enviarPorSmtp: vi.fn() }));
vi.mock("../smtp", async (orig) => ({ ...(await orig<typeof import("../smtp")>()), enviarPorSmtp: smtp.enviarPorSmtp }));
const loggerMock = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: loggerMock }));

import { emailConfigurado, escolherMotor, sendSystemEmail } from "../enviar";

const EMAIL = { to: "ana@exemplo.com.br", subject: "Assunto", html: "<p>Corpo</p>" };

describe("escolherMotor", () => {
  it("nada configurado: null", () => {
    expect(escolherMotor({})).toBeNull();
  });
  it("só a chave do Resend: resend (caminho hospedado, igual ao de antes)", () => {
    expect(escolherMotor({ RESEND_API_KEY: "re_x" })).toBe("resend");
  });
  it("só SMTP_HOST: smtp", () => {
    expect(escolherMotor({ SMTP_HOST: "correio" })).toBe("smtp");
  });
  it("os dois configurados: o Resend vence (a instalação hospedada nunca muda)", () => {
    expect(escolherMotor({ RESEND_API_KEY: "re_x", SMTP_HOST: "correio" })).toBe("resend");
  });
  it("EMAIL_MOTOR escolhe explicitamente, mas só um motor que está configurado", () => {
    expect(escolherMotor({ RESEND_API_KEY: "re_x", SMTP_HOST: "c", EMAIL_MOTOR: "smtp" })).toBe("smtp");
    expect(escolherMotor({ RESEND_API_KEY: "re_x", SMTP_HOST: "c", EMAIL_MOTOR: "resend" })).toBe("resend");
    expect(escolherMotor({ RESEND_API_KEY: "re_x", EMAIL_MOTOR: "smtp" })).toBeNull();
    expect(escolherMotor({ SMTP_HOST: "c", EMAIL_MOTOR: "resend" })).toBeNull();
  });
});

// Casos movidos de `resend.test.ts` (a fachada `resend.ts` foi removida).
describe("sendSystemEmail", () => {
  const originalKey = process.env.RESEND_API_KEY;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    if (originalKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalKey;
  });

  it("sem RESEND_API_KEY vira no-op — não chama fetch", async () => {
    delete process.env.RESEND_API_KEY;
    await sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // D-D (validação em produção, 2026-09-28): uma produção ficou sem
  // chave e nenhum e-mail saiu sem ninguém perceber. Em produção a ausência
  // vira `error` (alerta); em dev/teste segue `warn`.
  it("sem chave em produção → log de ERRO", async () => {
    delete process.env.RESEND_API_KEY;
    vi.stubEnv("NODE_ENV", "production");
    await sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" });
    expect(loggerMock.error).toHaveBeenCalledTimes(1);
    expect(loggerMock.warn).not.toHaveBeenCalled();
  });

  it("sem chave fora de produção → só warn (dev/teste não quebram)", async () => {
    delete process.env.RESEND_API_KEY;
    vi.stubEnv("NODE_ENV", "development");
    await sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" });
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  it("emailConfigurado reflete a presença da chave, sem expor o valor", () => {
    delete process.env.RESEND_API_KEY;
    expect(emailConfigurado()).toBe(false);
    process.env.RESEND_API_KEY = "re_test_123";
    expect(emailConfigurado()).toBe(true);
  });

  it("com chave, chama a API do Resend com from/to/subject/html", async () => {
    process.env.RESEND_API_KEY = "re_test_123";
    fetchMock.mockResolvedValue({ ok: true });

    await sendSystemEmail({ to: "a@b.com", subject: "Assunto", html: "<p>Corpo</p>" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(opts.headers.Authorization).toBe("Bearer re_test_123");
    const body = JSON.parse(opts.body);
    expect(body.to).toBe("a@b.com");
    expect(body.subject).toBe("Assunto");
    expect(body.html).toBe("<p>Corpo</p>");
    expect(body.from).toContain("PaviTrack.Studio");
  });

  describe("remetente (From)", () => {
    async function fromEnviado(): Promise<string> {
      process.env.RESEND_API_KEY = "re_test_123";
      fetchMock.mockResolvedValue({ ok: true });
      await sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" });
      return JSON.parse(fetchMock.mock.calls[0][1].body).from;
    }

    it("dev/teste sem a variável: nome do produto + endereço neutro de exemplo", async () => {
      vi.stubEnv("EMAIL_REMETENTE", undefined);
      expect(await fromEnviado()).toBe("PaviTrack.Studio <nao-responda@exemplo.com.br>");
    });

    it("produção sem EMAIL_REMETENTE: não envia, loga erro acionável e emailConfigurado fica false", async () => {
      process.env.RESEND_API_KEY = "re_test_123";
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("EMAIL_REMETENTE", "");
      expect(emailConfigurado()).toBe(false);
      expect(await sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" })).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
      const msg = String(loggerMock.error.mock.calls[0]?.[1] ?? loggerMock.error.mock.calls[0]?.[0]);
      expect(msg).toMatch(/EMAIL_REMETENTE/);
    });

    it("produção com EMAIL_REMETENTE: envia normalmente", async () => {
      process.env.RESEND_API_KEY = "re_test_123";
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("EMAIL_REMETENTE", "avisos@exemplo.com.br");
      expect(emailConfigurado()).toBe(true);
      expect(await fromEnviado()).toBe("PaviTrack.Studio <avisos@exemplo.com.br>");
    });

    it("EMAIL_REMETENTE troca só o endereço; o nome vem da marca", async () => {
      vi.stubEnv("EMAIL_REMETENTE", "  avisos@exemplo.com.br ");
      expect(await fromEnviado()).toBe("PaviTrack.Studio <avisos@exemplo.com.br>");
    });

    it("EMAIL_REMETENTE vazio (dev/teste) volta ao padrão neutro", async () => {
      vi.stubEnv("EMAIL_REMETENTE", "");
      expect(await fromEnviado()).toBe("PaviTrack.Studio <nao-responda@exemplo.com.br>");
    });
  });

  // T-214 D1: o convite mostra o resultado REAL do envio ao admin.
  it("devolve true só quando o Resend aceita o envio", async () => {
    process.env.RESEND_API_KEY = "re_test_123";
    fetchMock.mockResolvedValue({ ok: true });
    await expect(
      sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" })
    ).resolves.toBe(true);
  });

  it("sem chave devolve false", async () => {
    delete process.env.RESEND_API_KEY;
    await expect(
      sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" })
    ).resolves.toBe(false);
  });

  // B-17: sem timeout, um Resend lento prende a server action indefinidamente.
  it("a chamada ao Resend leva um AbortSignal de timeout", async () => {
    process.env.RESEND_API_KEY = "re_test_123";
    fetchMock.mockResolvedValue({ ok: true });
    await sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" });
    const [, opts] = fetchMock.mock.calls[0];
    expect(opts.signal).toBeInstanceOf(AbortSignal);
  });

  it("resposta não-ok não lança — best-effort, não derruba o caller", async () => {
    process.env.RESEND_API_KEY = "re_test_123";
    fetchMock.mockResolvedValue({ ok: false, status: 422, text: async () => "erro" });

    await expect(
      sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" })
    ).resolves.toBe(false);
  });

  it("erro de rede não lança — best-effort", async () => {
    process.env.RESEND_API_KEY = "re_test_123";
    fetchMock.mockRejectedValue(new Error("network down"));

    await expect(
      sendSystemEmail({ to: "a@b.com", subject: "X", html: "<p>Y</p>" })
    ).resolves.toBe(false);
  });

  // T-181 (SPECS-Pavicycle.studio.md §Conta-Cancelamento): o destinatário
  // NUNCA vai para o log — e-mail + assunto ("Restaurar sua conta") ligaria
  // uma pessoa a uma conta cancelada. Fica assunto/status/código do erro.
  describe("log sem o destinatário", () => {
    const EMAIL_PESSOA = "pessoa@cliente.com";
    const logs = () => JSON.stringify([...loggerMock.warn.mock.calls, ...loggerMock.error.mock.calls]);

    it("sem RESEND_API_KEY", async () => {
      delete process.env.RESEND_API_KEY;
      await sendSystemEmail({ to: EMAIL_PESSOA, subject: "Restaurar sua conta", html: "<p>Y</p>" });
      expect(logs()).toContain("Restaurar sua conta");
      expect(logs()).not.toContain(EMAIL_PESSOA);
    });

    it("fetch falha", async () => {
      process.env.RESEND_API_KEY = "re_test_123";
      fetchMock.mockRejectedValue(new Error("network down"));
      await sendSystemEmail({ to: EMAIL_PESSOA, subject: "Restaurar sua conta", html: "<p>Y</p>" });
      expect(loggerMock.error).toHaveBeenCalled();
      expect(logs()).not.toContain(EMAIL_PESSOA);
    });

    it("Resend recusa e ecoa o endereço no corpo: loga só status e código", async () => {
      process.env.RESEND_API_KEY = "re_test_123";
      fetchMock.mockResolvedValue({
        ok: false,
        status: 422,
        text: async () =>
          JSON.stringify({ statusCode: 422, name: "validation_error", message: `Invalid to: ${EMAIL_PESSOA}` }),
      });
      await sendSystemEmail({ to: EMAIL_PESSOA, subject: "Restaurar sua conta", html: "<p>Y</p>" });
      expect(logs()).toContain("validation_error");
      expect(logs()).toContain("422");
      expect(logs()).not.toContain(EMAIL_PESSOA);
    });
  });
});

describe("EMAIL_RESPONDER_PARA", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const corpoResend = () => JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body) as Record<string, unknown>;
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("RESEND_API_KEY", "re_x");
    vi.stubEnv("SMTP_HOST", "");
    vi.stubEnv("EMAIL_REMETENTE", "nao-responda@exemplo.com.br");
    vi.stubEnv("EMAIL_RESPONDER_PARA", "");
    smtp.enviarPorSmtp.mockResolvedValue(true);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("Resend, válida: o corpo leva reply_to (com trim)", async () => {
    vi.stubEnv("EMAIL_RESPONDER_PARA", "  contato@exemplo.com.br ");
    expect(await sendSystemEmail(EMAIL)).toBe(true);
    expect(corpoResend().reply_to).toBe("contato@exemplo.com.br");
  });

  it("Resend, ausente: o corpo não tem a chave reply_to", async () => {
    expect(await sendSystemEmail(EMAIL)).toBe(true);
    expect("reply_to" in corpoResend()).toBe(false);
    expect(loggerMock.warn).not.toHaveBeenCalled();
  });

  it("Resend, inválida: sem a chave, com aviso sem o valor, e o e-mail sai", async () => {
    vi.stubEnv("EMAIL_RESPONDER_PARA", "isto-nao-e-email");
    expect(await sendSystemEmail(EMAIL)).toBe(true);
    expect("reply_to" in corpoResend()).toBe(false);
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(loggerMock.warn.mock.calls)).not.toContain("isto-nao-e-email");
  });

  it("SMTP, válida: repassa o endereço de resposta ao motor", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("SMTP_HOST", "correio");
    vi.stubEnv("EMAIL_RESPONDER_PARA", "contato@exemplo.com.br");
    expect(await sendSystemEmail(EMAIL)).toBe(true);
    expect(smtp.enviarPorSmtp.mock.calls[0][3]).toBe("contato@exemplo.com.br");
  });

  it("SMTP, ausente ou inválida: não repassa endereço", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("SMTP_HOST", "correio");
    await sendSystemEmail(EMAIL);
    vi.stubEnv("EMAIL_RESPONDER_PARA", "lixo");
    await sendSystemEmail(EMAIL);
    expect(smtp.enviarPorSmtp.mock.calls[0][3]).toBeUndefined();
    expect(smtp.enviarPorSmtp.mock.calls[1][3]).toBeUndefined();
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);
  });
});

describe("sendSystemEmail com SMTP", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("SMTP_HOST", "correio");
    vi.stubEnv("SMTP_PORT", "1025");
    vi.stubEnv("EMAIL_REMETENTE", "nao-responda@exemplo.com.br");
    smtp.enviarPorSmtp.mockResolvedValue(true);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("envia pelo SMTP, com o remetente da regra da Onda 3, e não chama o Resend", async () => {
    expect(await sendSystemEmail(EMAIL)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    const [cfg, from, email] = smtp.enviarPorSmtp.mock.calls[0];
    expect(cfg).toMatchObject({ host: "correio", port: 1025 });
    expect(from).toBe("PaviTrack.Studio <nao-responda@exemplo.com.br>");
    expect(email).toEqual(EMAIL);
  });

  it("devolve false quando o SMTP recusa", async () => {
    smtp.enviarPorSmtp.mockResolvedValue(false);
    expect(await sendSystemEmail(EMAIL)).toBe(false);
  });

  it("emailConfigurado vale com SMTP", () => {
    expect(emailConfigurado()).toBe(true);
  });

  it("em produção sem EMAIL_REMETENTE: não envia, loga erro, emailConfigurado false (mesma regra do Resend)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_REMETENTE", "");
    expect(emailConfigurado()).toBe(false);
    expect(await sendSystemEmail(EMAIL)).toBe(false);
    expect(smtp.enviarPorSmtp).not.toHaveBeenCalled();
    expect(loggerMock.error).toHaveBeenCalledTimes(1);
  });

  it("sem nenhum motor: no-op com log, o convite continua devolvendo o link ao administrador (false)", async () => {
    vi.stubEnv("SMTP_HOST", "");
    expect(emailConfigurado()).toBe(false);
    expect(await sendSystemEmail(EMAIL)).toBe(false);
    expect(smtp.enviarPorSmtp).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loggerMock.warn).toHaveBeenCalledTimes(1);
  });
});
