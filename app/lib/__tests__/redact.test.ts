import { describe, it, expect } from "vitest";
import { redactEventoSentry } from "@/lib/redact";

describe("redactEventoSentry", () => {
  it("tira a query de request.url, query_string e breadcrumbs", () => {
    const ev = {
      request: {
        url: "https://x/restaurar-conta/nova?token=abc",
        query_string: "token=abc" as string | undefined,
      },
      breadcrumbs: [
        { data: { url: "/convite?token=def", to: "/recuperar-senha/nova?token=ghi", from: "/login#jkl" } },
        { message: "ok" },
      ],
    };
    const out = redactEventoSentry(ev);
    expect(out.request.url).toBe("https://x/restaurar-conta/nova");
    expect(out.request.query_string).toBeUndefined();
    expect(out.breadcrumbs[0].data?.url).toBe("/convite");
    expect(out.breadcrumbs[0].data?.to).toBe("/recuperar-senha/nova");
    expect(out.breadcrumbs[1]).toEqual({ message: "ok" });
    expect(JSON.stringify(out)).not.toMatch(/abc|def|ghi|jkl/);
  });

  it("query_string em objeto ou array também sai", () => {
    const obj = redactEventoSentry({ request: { query_string: { t: "abc" } as unknown } });
    const arr = redactEventoSentry({ request: { query_string: [["t", "abc"]] as unknown } });
    expect(JSON.stringify([obj, arr])).not.toMatch(/abc/);
  });

  it("não altera o evento original", () => {
    const ev = { request: { url: "https://x/convite?token=abc" } };
    redactEventoSentry(ev);
    expect(ev.request.url).toBe("https://x/convite?token=abc");
  });

  it("evento sem request nem breadcrumbs passa intacto", () => {
    expect(redactEventoSentry({ message: "boom" })).toEqual({ message: "boom" });
  });

  it("continua censurando chave sensível", () => {
    expect(redactEventoSentry({ extra: { email: "a@b" } }).extra.email).toBe("[REDACTED]");
  });

  // Etapa 8 (Sentry 11): segunda barreira — o padrão da 11 coleta cookie, corpo e usuário/IP.
  describe("segunda barreira de privacidade (LGPD)", () => {
    const eventoReal = () => ({
      message: "boom",
      request: {
        url: "https://app.exemplo.com.br/convite?token=abc",
        method: "POST",
        query_string: "token=abc",
        cookies: { app_jwt: "eyJsegredo", sb: "x" },
        data: { email: "maria@exemplo.com.br", senha: "hunter2", observacao: "texto livre do formulário" },
        headers: {
          Cookie: "app_jwt=eyJsegredo",
          Authorization: "Bearer eyJsegredo",
          "Set-Cookie": "app_jwt=novo",
          "x-forwarded-for": "200.1.2.3",
          "x-real-ip": "200.1.2.3",
          "user-agent": "Mozilla/5.0",
        },
      },
      user: { id: "u1", email: "maria@exemplo.com.br", ip_address: "200.1.2.3", username: "maria" },
    });

    it("remove request.cookies e request.data", () => {
      const out = redactEventoSentry(eventoReal());
      expect(out.request).not.toHaveProperty("cookies");
      expect(out.request).not.toHaveProperty("data");
    });

    it("remove cookie, authorization e set-cookie dos cabeçalhos, em qualquer caixa", () => {
      const h = redactEventoSentry(eventoReal()).request.headers as Record<string, unknown>;
      for (const k of Object.keys(h)) expect(k.toLowerCase()).not.toMatch(/^(cookie|authorization|set-cookie)$/);
      expect(h["user-agent"]).toBe("Mozilla/5.0");
    });

    it("remove IP de cabeçalhos de proxy", () => {
      const h = redactEventoSentry(eventoReal()).request.headers as Record<string, unknown>;
      expect(h).not.toHaveProperty("x-forwarded-for");
      expect(h).not.toHaveProperty("x-real-ip");
    });

    it("remove user.email, user.ip_address e user.username", () => {
      const u = redactEventoSentry(eventoReal()).user as Record<string, unknown>;
      expect(u).not.toHaveProperty("email");
      expect(u).not.toHaveProperty("ip_address");
      expect(u).not.toHaveProperty("username");
    });

    it("nada do conteúdo sensível sobra no JSON do evento", () => {
      const s = JSON.stringify(redactEventoSentry(eventoReal()));
      expect(s).not.toMatch(/eyJsegredo|hunter2|maria@exemplo|200\.1\.2\.3|texto livre|token=abc|app_jwt/);
    });
  });
});
