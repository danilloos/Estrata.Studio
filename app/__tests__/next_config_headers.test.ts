import { describe, it, expect, vi, afterEach } from "vitest";

// T-224 F4 (item 18): cabeçalhos de produção do next.config.
type Header = { key: string; value: string };
type Regra = { source: string; headers: Header[] };

async function carregar() {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  // @ts-expect-error -- next.config.mjs é JS sem declaração de tipo
  const mod = await import("../next.config.mjs");
  const cfg = mod.default as { poweredByHeader?: boolean; headers: () => Promise<Regra[]> };
  return { cfg, regras: await cfg.headers() };
}

function valor(regras: Regra[], source: string, key: string) {
  return regras.find((r) => r.source === source)?.headers.find((h) => h.key === key)?.value;
}

describe("T-224 F4 cabeçalhos de produção", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("não anuncia o framework (x-powered-by)", async () => {
    const { cfg } = await carregar();
    expect(cfg.poweredByHeader).toBe(false);
  });

  it("isola a janela e os recursos na própria origem (COOP/CORP)", async () => {
    const { regras } = await carregar();
    expect(valor(regras, "/(.*)", "Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(valor(regras, "/(.*)", "Cross-Origin-Resource-Policy")).toBe("same-origin");
  });

  it("o logo público continua carregável por outra origem (e-mail)", async () => {
    const { regras } = await carregar();
    const publico = regras.filter((r) => r.source.startsWith("/api/arquivos/publico"));
    expect(publico).toHaveLength(1);
    // Regra específica vem DEPOIS da geral: no Next a última vence para a mesma chave.
    expect(regras.indexOf(publico[0])).toBeGreaterThan(regras.findIndex((r) => r.source === "/(.*)"));
    expect(valor(regras, publico[0].source, "Cross-Origin-Resource-Policy")).toBe("cross-origin");
  });

  // Q-02 (r2): a logomarca dos e-mails (/brand/…) é carregada direto pelo navegador em webmail.
  // Valor efetivo = o da ÚLTIMA regra que casa com o caminho (como o Next aplica).
  const efetivo = (regras: Regra[], caminho: string) => {
    const casa = (src: string) => new RegExp(`^${src.replace(/:path\*/g, ".*").replace(/\(\.\*\)/g, ".*")}$`).test(caminho);
    return regras
      .filter((r) => casa(r.source))
      .flatMap((r) => r.headers)
      .filter((h) => h.key === "Cross-Origin-Resource-Policy")
      .at(-1)?.value;
  };

  it("a logomarca dos e-mails carrega de outra origem; o resto do app continua same-origin", async () => {
    const { regras } = await carregar();
    expect(efetivo(regras, "/brand/pavicycle-studio-lockup.png")).toBe("cross-origin");
    expect(efetivo(regras, "/home")).toBe("same-origin");
    expect(efetivo(regras, "/api/fichas/abc/export")).toBe("same-origin");
  });

  // Páginas que recebem um token de uso único no endereço (convite, nova senha, restaurar conta): o navegador
  // não pode mandar o endereço completo (com o token) como Referer nem para a própria origem (vai para o log do proxy).
  // O `source` do Next casa só o caminho; a query string não entra.
  const politicaDeReferrer = (regras: Regra[], caminho: string) => {
    const casa = (src: string) => new RegExp(`^${src.replace(/:path\*/g, ".*").replace(/\(\.\*\)/g, ".*")}$`).test(caminho);
    return regras
      .filter((r) => casa(r.source))
      .flatMap((r) => r.headers)
      .filter((h) => h.key === "Referrer-Policy")
      .at(-1)?.value;
  };

  it.each(["/convite", "/recuperar-senha/nova", "/restaurar-conta/nova"])(
    "%s não manda Referer nenhum (o endereço carrega um token)",
    async (caminho) => {
      const { regras } = await carregar();
      expect(politicaDeReferrer(regras, caminho)).toBe("no-referrer");
    },
  );

  it("o resto do app mantém a política geral, inclusive as telas de pedido de link", async () => {
    const { regras } = await carregar();
    for (const caminho of ["/home", "/login", "/recuperar-senha", "/restaurar-conta", "/api/fichas/abc/export"]) {
      expect(politicaDeReferrer(regras, caminho), caminho).toBe("strict-origin-when-cross-origin");
    }
  });
});
