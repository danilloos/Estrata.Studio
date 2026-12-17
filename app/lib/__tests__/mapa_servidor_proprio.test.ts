/**
 * Fundo de mapa do servidor próprio: o padrão é o estilo aberto "liberty" do OpenFreeMap, sem chave (decisão do dono, 2026-12-16).
 *
 * O que este arquivo guarda:
 *  - o modelo de variáveis e o compose trazem o padrão (e o compose só o aplica quando a variável NÃO está definida: `-`, não
 *    `:-`; assim `MAPA_ESTILO_URL=` vazio no .env é a saída para quem usa a chave do MapTiler);
 *  - a CSP libera só a origem derivada da configuração (nenhum domínio fixo no código);
 *  - a escolha do estilo: o estilo configurado vale sem chave, o vazio devolve o caminho da chave do MapTiler (produção atual);
 *  - a atribuição OpenStreetMap/OpenMapTiles continua visível: nenhum mapa a desliga e nenhum CSS a esconde.
 */
import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildCsp } from "@/lib/csp";
import { maptilerStyleUrl } from "@/lib/maptiler";

const RAIZ = path.join(process.cwd(), "..");
const lerRepo = (...p: string[]) => fs.readFileSync(path.join(RAIZ, ...p), "utf8");
const LIBERTY = "https://tiles.openfreemap.org/styles/liberty";

function arquivos(pasta: string, ok: (nome: string) => boolean, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(pasta, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".next" || e.name === "__tests__") continue;
    const p = path.join(pasta, e.name);
    if (e.isDirectory()) arquivos(p, ok, acc);
    else if (ok(e.name)) acc.push(p);
  }
  return acc;
}

describe("servidor próprio: modelo de variáveis e compose", () => {
  it(".env.exemplo traz o estilo liberty como valor ativo (não comentado) de MAPA_ESTILO_URL", () => {
    const linhas = lerRepo("deploy", "servidor-proprio", ".env.exemplo").split(/\r?\n/);
    expect(linhas).toContain(`MAPA_ESTILO_URL=${LIBERTY}`);
    expect(linhas.filter((l) => /^MAPA_ESTILO_URL=/.test(l))).toHaveLength(1);
  });

  it(".env.exemplo explica a troca pela chave do MapTiler, a internet exigida e a falta de satélite", () => {
    const txt = lerRepo("deploy", "servidor-proprio", ".env.exemplo");
    expect(txt).toMatch(/MapTiler/);
    expect(txt).toMatch(/NEXT_PUBLIC_MAPTILER_KEY/);
    expect(txt).toMatch(/sat[ée]lite/i);
    expect(txt).toMatch(/internet/i);
  });

  it("compose: sem a variável definida vale o liberty; definida vazia fica vazia (usa a chave do MapTiler)", () => {
    const compose = lerRepo("deploy", "servidor-proprio", "docker-compose.yml");
    // A expressão `${VAR-padrão}` (sem dois pontos) só usa o padrão quando VAR não existe; `${VAR:-padrão}` também usaria
    // com VAR vazia e não deixaria a chave do MapTiler valer.
    expect(compose).toContain(`MAPA_ESTILO_URL: \${MAPA_ESTILO_URL-${LIBERTY}}`);
    expect(compose).not.toMatch(/^\s+MAPA_ESTILO_URL: \$\{MAPA_ESTILO_URL:-\}/m);
  });
});

describe("servidor próprio: CSP derivada do estilo", () => {
  it("o estilo liberty libera só a origem (sem caminho) no connect-src", () => {
    const connect =
      buildCsp("x", undefined, { mapaEstiloUrl: LIBERTY })
        .split(";")
        .map((d) => d.trim())
        .find((d) => d.startsWith("connect-src")) ?? "";
    expect(connect).toContain(" https://tiles.openfreemap.org");
    expect(connect).not.toContain("/styles");
  });

  it("nenhum domínio de mapa fica fixo no código da CSP", () => {
    expect(lerRepo("app", "lib", "csp.ts")).not.toMatch(/openfreemap\.org|maptiler\.com/i);
  });
});

describe("servidor próprio: escolha do estilo", () => {
  afterEach(() => {
    delete process.env.MAPA_ESTILO_URL;
    delete process.env.NEXT_PUBLIC_MAPTILER_KEY;
    delete process.env.NEXT_PUBLIC_MAPA_ESTILO_URL;
    delete window.__MAPTILER_KEY__;
    delete window.__MAPA_ESTILO_URL__;
  });

  it("liberty configurado vale sem chave, no mapa comum e no híbrido (não há satélite)", () => {
    process.env.MAPA_ESTILO_URL = LIBERTY;
    expect(maptilerStyleUrl("streets-v2")).toBe(LIBERTY);
    expect(maptilerStyleUrl("hybrid")).toBe(LIBERTY);
  });

  it("liberty vence a chave do MapTiler quando as duas existem", () => {
    process.env.MAPA_ESTILO_URL = LIBERTY;
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "chave-fictícia";
    expect(maptilerStyleUrl("streets-v2")).toBe(LIBERTY);
  });

  it("MAPA_ESTILO_URL vazio com chave: volta ao MapTiler (produção atual e a troca documentada)", () => {
    process.env.MAPA_ESTILO_URL = "";
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "chave-fictícia";
    expect(maptilerStyleUrl("streets-v2")).toBe("https://api.maptiler.com/maps/streets-v2/style.json?key=chave-fictícia");
  });
});

describe("atribuição do mapa", () => {
  it("nenhum mapa desliga o controle de atribuição e nenhum CSS o esconde", () => {
    const fontes = arquivos(path.join(RAIZ, "app"), (n) => /\.(tsx?|css)$/.test(n));
    expect(fontes.length).toBeGreaterThan(50);
    for (const f of fontes) {
      const txt = fs.readFileSync(f, "utf8");
      expect(txt, f).not.toMatch(/attributionControl\s*:\s*false/);
      expect(txt, f).not.toMatch(/maplibregl-ctrl-attrib[^{]*\{[^}]*display\s*:\s*none/);
    }
  });
});
