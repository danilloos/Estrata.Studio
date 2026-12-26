import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * `DataTable` recebe funções (`accessor`, `render`, `rowKey`). Página do servidor não passa função a componente de
 * cliente: quebra só em execução, com linhas na tela, e nem os tipos nem o build avisam.
 */
const RAIZ = join(__dirname, "..", "..");

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (nome === "__tests__") return [];
    return statSync(caminho).isDirectory() ? arquivos(caminho) : caminho.endsWith(".tsx") ? [caminho] : [];
  });
}

describe("DataTable", () => {
  it("só é usada por arquivo com 'use client'", () => {
    const usam = ["app", "components"]
      .flatMap((p) => arquivos(join(RAIZ, p)))
      .filter((f) => /import \{[^}]*\bDataTable\b[^}]*\} from/.test(readFileSync(f, "utf-8")));
    expect(usam.length).toBeGreaterThan(0);
    const noServidor = usam.filter((f) => !/^\s*["']use client["']/.test(readFileSync(f, "utf-8"))).map((f) => relative(RAIZ, f));
    expect(noServidor).toEqual([]);
  });
});
