import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const smtp = vi.hoisted(() => ({ enviarPorSmtp: vi.fn() }));
vi.mock("../smtp", async (orig) => ({ ...(await orig<typeof import("../smtp")>()), enviarPorSmtp: smtp.enviarPorSmtp }));
const loggerMock = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: loggerMock }));

import { emailConfigurado, escolherMotor, sendSystemEmail } from "../enviar";
import * as fachada from "../resend";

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

describe("a fachada resend.ts continua exportando a mesma API", () => {
  it("sendSystemEmail e emailConfigurado são os mesmos de enviar.ts", () => {
    expect(fachada.sendSystemEmail).toBe(sendSystemEmail);
    expect(fachada.emailConfigurado).toBe(emailConfigurado);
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
    expect(from).toBe("Estrata.Studio <nao-responda@exemplo.com.br>");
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
