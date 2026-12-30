/**
 * T-214 C-04 — guarda: o `middleware.ts` não protege `/api`, então toda
 * `route.ts` precisa checar a sessão por conta própria. Uma rota nova sem a
 * checagem (e fora da allowlist de rotas públicas) derruba este teste.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const RAIZ_API = path.resolve(__dirname, "..");

/** Rotas públicas de propósito. Cada entrada precisa de justificativa. */
const PUBLICAS: Record<string, string> = {
  "health/route.ts": "sonda de saúde do Render, sem dado de negócio",
  "rotinas/route.ts": "situação das rotinas para um vigia de fora; devolve só ok, parada ou com_falha, sem contagem nem identificador",
  "movel/entrar/route.ts": "login do aplicativo de campo, com os limites do site; a origem é conferida (teste da própria rota)",
  "movel/sair/route.ts": "encerra a sessão do token recebido; sem token responde 401 (teste da própria rota)",
  "versao/route.ts": "número de build do servidor (carimbo de data/hora do build); a tela aberta compara com o dela, inclusive na tela de login",
  "arquivos/publico/[...path]/route.ts": "logo do cliente no laudo/cabeçalho; só imagem raster do prefixo tenant-logos",
};

const CHECAGENS = [/auth\.getUser\(/, /resolveUserContext\(/, /autorizar\(/, /comSessaoMovel\(/];

function listarRotas(dir: string): string[] {
  const achados: string[] = [];
  for (const nome of readdirSync(dir)) {
    const cheio = path.join(dir, nome);
    if (statSync(cheio).isDirectory()) achados.push(...listarRotas(cheio));
    else if (nome === "route.ts") achados.push(cheio);
  }
  return achados;
}

const rotas = listarRotas(RAIZ_API).map((f) => path.relative(RAIZ_API, f).split(path.sep).join("/"));

/** T-224 F3 (C-26): rota com POST confere a origem antes de qualquer efeito. */
describe("rotas de /api com POST exigem origem do próprio site", () => {
  for (const rota of rotas.filter((r) => !(r in PUBLICAS))) {
    const fonte = readFileSync(path.join(RAIZ_API, rota), "utf8");
    if (!/export\s+(async\s+)?function\s+POST\b/.test(fonte)) continue;
    it(`${rota} chama recusarOrigemInvalida`, () => {
      expect(fonte).toMatch(/recusarOrigemInvalida\(/);
    });
  }
});

describe("rotas de /api exigem sessão", () => {
  it("encontra as rotas (a varredura não está vazia)", () => {
    expect(rotas.length).toBeGreaterThanOrEqual(10);
  });

  it("a allowlist só lista rotas que existem", () => {
    for (const p of Object.keys(PUBLICAS)) expect(rotas).toContain(p);
  });

  for (const rota of rotas.filter((r) => !(r in PUBLICAS))) {
    it(`${rota} checa a sessão`, () => {
      const fonte = readFileSync(path.join(RAIZ_API, rota), "utf8");
      expect(CHECAGENS.some((re) => re.test(fonte))).toBe(true);
    });
  }
});
