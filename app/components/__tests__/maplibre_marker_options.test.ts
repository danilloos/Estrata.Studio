import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Q-03 (r2): na maplibre-gl 6 o construtor do `Marker` recebe um objeto de opções (`{ element }`).
 * Passar o elemento direto compila (HTMLElement tem `draggable`, então o tipo "fraco" aceita), mas a
 * biblioteca ignora o elemento e desenha o pino padrão: o ponto colorido some e o clique do elemento não dispara.
 * O render em jsdom não pega (os testes simulam `Marker`), por isso o guarda lê o FONTE.
 */
const RAIZ = join(__dirname, "..", "..");
const PASTAS = ["app", "components", "lib"];

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    if (nome === "node_modules" || nome === "__tests__" || nome === ".next") return [];
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) return arquivos(p);
    return /\.(ts|tsx)$/.test(nome) && !/\.test\./.test(nome) ? [p] : [];
  });
}

describe("maplibre-gl 6 — Marker recebe objeto de opções", () => {
  it("nenhum `new maplibregl.Marker(...)` recebe o elemento direto", () => {
    const ruins: string[] = [];
    for (const pasta of PASTAS) {
      for (const arq of arquivos(join(RAIZ, pasta))) {
        const fonte = readFileSync(arq, "utf8");
        for (const m of fonte.matchAll(/new\s+(?:maplibregl\.)?Marker\(\s*([^)\s{][^)]*)\)/g)) {
          ruins.push(`${arq.replace(RAIZ + "/", "")}: ${m[0]}`);
        }
      }
    }
    expect(ruins).toEqual([]);
  });
});
