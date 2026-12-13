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
});
