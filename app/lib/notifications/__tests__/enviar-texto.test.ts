import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const smtp = vi.hoisted(() => ({ enviarPorSmtp: vi.fn().mockResolvedValue(true) }));
vi.mock("../smtp", async (orig) => ({ ...(await orig<typeof import("../smtp")>()), enviarPorSmtp: smtp.enviarPorSmtp }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

import { sendSystemEmail } from "../enviar";

const EMAIL = { to: "ana@exemplo.test", subject: "Assunto", html: "<p>Corpo</p>", text: "Corpo em texto" };

describe("a alternativa em texto puro chega aos dois motores", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("EMAIL_REMETENTE", "nao-responda@exemplo.test");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("Resend: o corpo leva html e text", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_x");
    await sendSystemEmail(EMAIL);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.html).toBe("<p>Corpo</p>");
    expect(body.text).toBe("Corpo em texto");
  });

  it("Resend: sem text, a chave não vai", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_x");
    await sendSystemEmail({ to: EMAIL.to, subject: EMAIL.subject, html: EMAIL.html });
    expect("text" in JSON.parse(fetchMock.mock.calls[0][1].body)).toBe(false);
  });

  it("SMTP: a mensagem entregue ao transporte leva o text", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("SMTP_HOST", "correio");
    await sendSystemEmail(EMAIL);
    expect(smtp.enviarPorSmtp.mock.calls[0][2]).toMatchObject({ html: "<p>Corpo</p>", text: "Corpo em texto" });
  });
});

describe("enviarPorSmtp repassa o text ao nodemailer", () => {
  it("sendMail recebe html e text; sem text, a chave não existe", async () => {
    vi.resetModules();
    vi.doUnmock("../smtp");
    const sendMail = vi.fn().mockResolvedValue({});
    vi.doMock("nodemailer", () => ({
      default: { createTransport: () => ({ sendMail, close: vi.fn() }) },
    }));
    const { enviarPorSmtp } = await import("../smtp");
    const cfg = { host: "correio", port: 1025, secure: false, auth: undefined };
    await enviarPorSmtp(cfg, "x <a@b.test>", EMAIL);
    expect(sendMail.mock.calls[0][0]).toMatchObject({ html: "<p>Corpo</p>", text: "Corpo em texto" });
    await enviarPorSmtp(cfg, "x <a@b.test>", { to: EMAIL.to, subject: EMAIL.subject, html: EMAIL.html });
    expect("text" in sendMail.mock.calls[1][0]).toBe(false);
  });
});
