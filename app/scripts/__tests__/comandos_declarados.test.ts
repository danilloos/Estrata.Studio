import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Cada comando de `package.json` que chama o executável de uma biblioteca
 * precisa ter essa biblioteca declarada. Sem isso o comando só funciona
 * enquanto outra biblioteca a trouxer junto: `instalacao:criar` parou quando a
 * ferramenta de testes deixou de trazer o `vite-node`.
 */
const pacote = JSON.parse(readFileSync(join(__dirname, "..", "..", "package.json"), "utf8")) as {
  scripts: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

/** Executável → biblioteca que o instala. */
const EXECUTAVEIS: Record<string, string> = {
  "vite-node": "vite-node",
  vitest: "vitest",
  next: "next",
  tsc: "typescript",
};

describe("comandos do package.json", () => {
  const declaradas = { ...pacote.dependencies, ...pacote.devDependencies };

  it.each(Object.entries(pacote.scripts))("%s usa só executável de biblioteca declarada", (_nome, comando) => {
    const usados = Object.keys(EXECUTAVEIS).filter((exe) => new RegExp(`(^|[\\s;&|])${exe}(\\s|$)`).test(comando));
    for (const exe of usados) expect(declaradas, `${exe} em "${comando}"`).toHaveProperty([EXECUTAVEIS[exe]]);
  });
});
