import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { emailConfigurado, sendSystemEmail } from "../resend";

const loggerMock = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: loggerMock }));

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
    expect(body.from).toContain("Estrata.Studio");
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
      expect(await fromEnviado()).toBe("Estrata.Studio <nao-responda@exemplo.com.br>");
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
      expect(await fromEnviado()).toBe("Estrata.Studio <avisos@exemplo.com.br>");
    });

    it("EMAIL_REMETENTE troca só o endereço; o nome vem da marca", async () => {
      vi.stubEnv("EMAIL_REMETENTE", "  avisos@exemplo.com.br ");
      expect(await fromEnviado()).toBe("Estrata.Studio <avisos@exemplo.com.br>");
    });

    it("EMAIL_REMETENTE vazio (dev/teste) volta ao padrão neutro", async () => {
      vi.stubEnv("EMAIL_REMETENTE", "");
      expect(await fromEnviado()).toBe("Estrata.Studio <nao-responda@exemplo.com.br>");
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
    const EMAIL = "pessoa@cliente.com";
    const logs = () => JSON.stringify([...loggerMock.warn.mock.calls, ...loggerMock.error.mock.calls]);

    it("sem RESEND_API_KEY", async () => {
      delete process.env.RESEND_API_KEY;
      await sendSystemEmail({ to: EMAIL, subject: "Restaurar sua conta", html: "<p>Y</p>" });
      expect(logs()).toContain("Restaurar sua conta");
      expect(logs()).not.toContain(EMAIL);
    });

    it("fetch falha", async () => {
      process.env.RESEND_API_KEY = "re_test_123";
      fetchMock.mockRejectedValue(new Error("network down"));
      await sendSystemEmail({ to: EMAIL, subject: "Restaurar sua conta", html: "<p>Y</p>" });
      expect(loggerMock.error).toHaveBeenCalled();
      expect(logs()).not.toContain(EMAIL);
    });

    it("Resend recusa e ecoa o endereço no corpo: loga só status e código", async () => {
      process.env.RESEND_API_KEY = "re_test_123";
      fetchMock.mockResolvedValue({
        ok: false,
        status: 422,
        text: async () =>
          JSON.stringify({ statusCode: 422, name: "validation_error", message: `Invalid to: ${EMAIL}` }),
      });
      await sendSystemEmail({ to: EMAIL, subject: "Restaurar sua conta", html: "<p>Y</p>" });
      expect(logs()).toContain("validation_error");
      expect(logs()).toContain("422");
      expect(logs()).not.toContain(EMAIL);
    });
  });
});
