import { describe, it, expect, vi, beforeEach } from "vitest";

const sendMail = vi.hoisted(() => vi.fn());
const close = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail, close })));
vi.mock("nodemailer", () => ({ default: { createTransport }, createTransport }));

const loggerMock = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: loggerMock }));

import { configSmtp, enviarPorSmtp } from "../smtp";

const EMAIL = { to: "ana@exemplo.com.br", subject: "Assunto", html: "<p>Corpo</p>" };

describe("configSmtp", () => {
  it("sem SMTP_HOST: null", () => {
    expect(configSmtp({})).toBeNull();
    expect(configSmtp({ SMTP_HOST: "  " })).toBeNull();
  });
  it("só o host: porta 587, sem TLS implícito, sem autenticação", () => {
    expect(configSmtp({ SMTP_HOST: "correio" })).toEqual({ host: "correio", port: 587, secure: false, auth: undefined });
  });
  it("SMTP_SECURE ligado: porta padrão 465", () => {
    for (const v of ["true", "1", "TRUE"]) {
      expect(configSmtp({ SMTP_HOST: "h", SMTP_SECURE: v })).toMatchObject({ port: 465, secure: true });
    }
    expect(configSmtp({ SMTP_HOST: "h", SMTP_SECURE: "false" })).toMatchObject({ port: 587, secure: false });
  });
  it("porta explícita vale; inválida cai no padrão", () => {
    expect(configSmtp({ SMTP_HOST: "h", SMTP_PORT: "2525" })).toMatchObject({ port: 2525 });
    expect(configSmtp({ SMTP_HOST: "h", SMTP_PORT: "abc" })).toMatchObject({ port: 587 });
    expect(configSmtp({ SMTP_HOST: "h", SMTP_PORT: "99999" })).toMatchObject({ port: 587 });
  });
  it("usuário e senha viram auth; usuário sem senha não", () => {
    expect(configSmtp({ SMTP_HOST: "h", SMTP_USER: "u", SMTP_PASS: "p" })?.auth).toEqual({ user: "u", pass: "p" });
    expect(configSmtp({ SMTP_HOST: "h", SMTP_USER: "u" })?.auth).toBeUndefined();
  });
});

describe("enviarPorSmtp", () => {
  const cfg = { host: "correio", port: 1025, secure: false, auth: undefined };
  beforeEach(() => {
    vi.clearAllMocks();
    sendMail.mockResolvedValue({ messageId: "x" });
  });

  it("monta o transporte com host, porta e tempos limite, envia e fecha", async () => {
    expect(await enviarPorSmtp(cfg, "PaviTrack.Studio <nao-responda@exemplo.com.br>", EMAIL)).toBe(true);
    const opts = (createTransport.mock.calls as unknown as Array<[Record<string, unknown>]>)[0][0];
    expect(opts).toMatchObject({ host: "correio", port: 1025, secure: false });
    expect(Number(opts.connectionTimeout)).toBeGreaterThan(0);
    expect(Number(opts.socketTimeout)).toBeGreaterThan(0);
    expect(sendMail).toHaveBeenCalledWith({
      from: "PaviTrack.Studio <nao-responda@exemplo.com.br>",
      to: EMAIL.to,
      subject: EMAIL.subject,
      html: EMAIL.html,
    });
    expect(close).toHaveBeenCalled();
  });

  it("com endereço de resposta: a mensagem leva replyTo; sem ele, a chave não existe", async () => {
    await enviarPorSmtp(cfg, "x <a@b.com>", EMAIL, "contato@exemplo.com.br");
    expect(sendMail.mock.calls[0][0]).toMatchObject({ replyTo: "contato@exemplo.com.br" });
    await enviarPorSmtp(cfg, "x <a@b.com>", EMAIL);
    expect("replyTo" in sendMail.mock.calls[1][0]).toBe(false);
  });

  it("recusa do servidor: false, log só com o código, sem o destinatário", async () => {
    sendMail.mockRejectedValue(Object.assign(new Error(`550 recusou ${EMAIL.to}`), { code: "EENVELOPE", responseCode: 550 }));
    expect(await enviarPorSmtp(cfg, "x <a@b.com>", EMAIL)).toBe(false);
    expect(loggerMock.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(loggerMock.error.mock.calls)).not.toContain(EMAIL.to);
    expect(JSON.stringify(loggerMock.error.mock.calls)).toContain("EENVELOPE");
    expect(close).toHaveBeenCalled();
  });

  it("nunca lança, mesmo se o transporte falhar ao ser criado", async () => {
    createTransport.mockImplementationOnce(() => {
      throw new Error("boom");
    });
    expect(await enviarPorSmtp(cfg, "x <a@b.com>", EMAIL)).toBe(false);
  });
});
