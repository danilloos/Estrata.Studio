import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Migração zod 3 → 4: o texto das mensagens padrão do zod 4 é diferente, e o
 * mapa que devolve o texto do zod 3 (`lib/zod.ts`, via `z.config`) só vale
 * para quem carrega esse arquivo antes do primeiro `parse`. Por isso todo
 * código de produção importa `z` de `@/lib/zod`, nunca de `"zod"`.
 *
 * Guarda: nenhum arquivo do app, fora de teste, importa VALOR de `"zod"`.
 * Permitido: `import type … from "zod"` (some na compilação).
 */
const RAIZ = join(__dirname, "..", "..");
const PERMITIDOS = ["lib/zod.ts"];
const PULAR = new Set(["node_modules", ".next", "__tests__", "coverage", ".git"]);
const EXT = /\.(tsx?|mts|cts|jsx?|mjs|cjs)$/;
const TESTE = /\.test\.(tsx?|mts|cts|jsx?|mjs|cjs)$/;

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    if (PULAR.has(nome)) return [];
    const caminho = join(dir, nome);
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });
}

const ALVO = `["']zod(?:/[^"']*)?["']`;
// import/export … from "zod" (inclusive em várias linhas)
const DE_ZOD = new RegExp(`\\b(import|export)\\s+(type\\s+)?([^;'"]*?)\\s*from\\s*${ALVO}`, "g");
const SO_EFEITO = new RegExp(`\\bimport\\s*${ALVO}`, "g");
const DINAMICO = new RegExp(`\\b(?:require|import)\\s*\\(\\s*${ALVO}`, "g");

/** `{ type A, type B }` não leva valor nenhum. */
function soTipos(clausula: string): boolean {
  const m = clausula.match(/^\{([^}]*)\}$/);
  if (!m) return false;
  const nomes = m[1].split(",").map((s) => s.trim()).filter(Boolean);
  return nomes.length > 0 && nomes.every((n) => /^type\s/.test(n));
}

/** Importações de valor de "zod" num texto de código. */
function importsDeValor(codigo: string): string[] {
  const achados: string[] = [];
  for (const m of codigo.matchAll(DE_ZOD)) {
    const [trecho, , tipo, clausula] = m;
    if (tipo || soTipos(clausula.trim())) continue;
    achados.push(trecho.replace(/\s+/g, " "));
  }
  for (const m of codigo.matchAll(SO_EFEITO)) achados.push(m[0]);
  for (const m of codigo.matchAll(DINAMICO)) achados.push(m[0]);
  return achados;
}

describe("importação do zod", () => {
  it("o detector separa valor de tipo", () => {
    expect(importsDeValor(`import { z } from "zod";`)).toHaveLength(1);
    expect(importsDeValor(`import { z, type ZodType } from 'zod'`)).toHaveLength(1);
    expect(importsDeValor(`import z from "zod"`)).toHaveLength(1);
    expect(importsDeValor(`import * as z from "zod/v4"`)).toHaveLength(1);
    expect(importsDeValor(`import "zod"`)).toHaveLength(1);
    expect(importsDeValor(`const z = require("zod")`)).toHaveLength(1);
    expect(importsDeValor(`const z = await import("zod")`)).toHaveLength(1);
    expect(importsDeValor(`export { z } from "zod"`)).toHaveLength(1);
    expect(importsDeValor(`import {\n  z,\n  type ZodType,\n} from "zod";`)).toHaveLength(1);
    expect(importsDeValor(`import type { ZodType } from "zod";`)).toEqual([]);
    expect(importsDeValor(`import type { z } from "zod"`)).toEqual([]);
    expect(importsDeValor(`import { type ZodType, type ZodError } from "zod"`)).toEqual([]);
    expect(importsDeValor(`import { z } from "@/lib/zod";`)).toEqual([]);
  });

  it("só lib/zod.ts importa valor de \"zod\" (o resto usa @/lib/zod)", () => {
    const restos = arquivos(RAIZ)
      .filter((f) => EXT.test(f) && !TESTE.test(f))
      .map((f) => relative(RAIZ, f).split("\\").join("/"))
      .filter((rel) => !PERMITIDOS.includes(rel))
      .filter((rel) => importsDeValor(readFileSync(join(RAIZ, rel), "utf-8")).length > 0);
    expect(restos).toEqual([]);
  });
});
