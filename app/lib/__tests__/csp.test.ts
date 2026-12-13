import { describe, it, expect } from "vitest";
import { buildCsp, escapeInlineScriptJson } from "@/lib/csp";

function connectSrc(csp: string): string {
  return csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("connect-src")) ?? "";
}

describe("buildCsp", () => {
  it("inclui o nonce no script-src junto com strict-dynamic", () => {
    const csp = buildCsp("abc123");
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
  });

  it("não contém unsafe-inline em script-src", () => {
    const csp = buildCsp("abc123");
    const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src"));
    expect(scriptSrc).toBeDefined();
    expect(scriptSrc).not.toContain("unsafe-inline");
  });

  // Onda 3: os hosts de erro e de mapa saem da configuração, não de constantes do fornecedor do mantenedor.
  const DSN_SAAS = "https://chave@o123.ingest.us.sentry.io/456";
  const ESTILO_MAPA = "https://api.maptiler.com/maps/streets-v2/style.json?key=segredo";

  it("sem configuração de monitoramento nem de mapa, o connect-src não cita nenhum dos dois", () => {
    const csp = buildCsp("x");
    expect(csp).not.toContain("supabase");
    expect(csp).not.toContain("maptiler");
    expect(csp).not.toContain("sentry");
  });

  it("com as variáveis de hoje (DSN do Sentry e estilo do MapTiler), os mesmos hosts de antes saem no connect-src", () => {
    const connect = connectSrc(buildCsp("x", undefined, { sentryDsn: DSN_SAAS, mapaEstiloUrl: ESTILO_MAPA }));
    expect(connect).toContain("https://api.maptiler.com");
    expect(connect).toContain("https://*.ingest.sentry.io");
    expect(connect).toContain("https://*.ingest.us.sentry.io");
    expect(connect).not.toContain("segredo");
  });

  it("DSN de servidor próprio libera só a origem dele; DSN inválido não altera nada", () => {
    const proprio = connectSrc(buildCsp("x", undefined, { sentryDsn: "https://k@erros.exemplo.test:9000/1" }));
    expect(proprio).toContain(" https://erros.exemplo.test:9000");
    expect(proprio).not.toContain("sentry.io");
    for (const dsn of ["", "nao-e-url", "javascript:alert(1)"]) {
      expect(connectSrc(buildCsp("x", undefined, { sentryDsn: dsn }))).toBe(connectSrc(buildCsp("x")));
    }
  });

  it("estilo de mapa em outro host libera a origem dele, só http/https", () => {
    expect(connectSrc(buildCsp("x", undefined, { mapaEstiloUrl: "https://tiles.exemplo.test/estilo.json" }))).toContain(" https://tiles.exemplo.test");
    expect(connectSrc(buildCsp("x", undefined, { mapaEstiloUrl: "javascript:alert(1)" }))).toBe(connectSrc(buildCsp("x")));
  });

  it("não libera o Faundr no navegador (T-253: só o servidor envia erros ao Faundr)", () => {
    // O host vem do DSN configurado (FAUNDR_DSN); sem a variável, um DSN de exemplo.
    const host = new URL(process.env.FAUNDR_DSN || "https://chave-falsa@erros.exemplo.test/1").host;
    expect(connectSrc(buildCsp("x"))).not.toContain(host);
  });

  it("libera a origem do endpoint de arquivos configurado (§Migracao-Neon §4)", () => {
    const connect = connectSrc(buildCsp("x", "http://127.0.0.1:54321"));
    expect(connect).toContain(" http://127.0.0.1:54321");
  });

  it("usa só a ORIGEM da URL configurada, sem caminho", () => {
    const connect = connectSrc(buildCsp("x", "https://db.exemplo.com.br/qualquer/caminho"));
    expect(connect).toContain(" https://db.exemplo.com.br");
    expect(connect).not.toContain("/qualquer");
  });

  it.each([undefined, "", "nao-e-url", "javascript:alert(1)", "https://x.com; script-src *"])(
    "URL ausente ou inválida (%s) não altera o connect-src",
    (url) => {
      expect(connectSrc(buildCsp("x", url))).toBe(connectSrc(buildCsp("x")));
    }
  );

  it("mantém frame-ancestors none e object-src none", () => {
    const csp = buildCsp("x");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  // T-224 F4 (item 18): formulário injetado não posta para outro site.
  it("limita o destino de formulário à própria origem", () => {
    expect(buildCsp("x")).toContain("form-action 'self'");
  });
});

describe("escapeInlineScriptJson", () => {
  it("escapa </script> para não quebrar a tag de script", () => {
    const json = JSON.stringify("</script><script>alert(1)</script>");
    const escaped = escapeInlineScriptJson(json);
    // Escapar só o "<" já basta: sem ele, o parser HTML não reconhece
    // "</script>" como fechamento de tag — não precisa escapar o ">" também.
    expect(escaped).not.toContain("<");
    expect(escaped).toContain("\\u003c/script>");
  });

  it("é no-op para strings sem '<'", () => {
    const json = JSON.stringify("https://lyibuhixfesbfgyjuxuh.supabase.co");
    expect(escapeInlineScriptJson(json)).toBe(json);
  });

  it("escapa string vazia sem erro", () => {
    expect(escapeInlineScriptJson(JSON.stringify(""))).toBe('""');
  });
});
