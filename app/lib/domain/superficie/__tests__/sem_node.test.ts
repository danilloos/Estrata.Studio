// Guarda: tudo sob `lib/domain/superficie/` (fora de `__tests__`) roda também no navegador, em Web Worker. Nenhum arquivo importa módulo de Node
// nem usa `Buffer`/`process`; o que é de Node (arquivo, zlib, createHash, sinais) fica em `scripts/`. Modelo: os testes de guarda de `lib/__tests__/`.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

const RAIZ = join(__dirname, "..");
const ESPERADOS = ["bloco.ts", "carga.ts", "constantes.ts", "fluxo.ts", "lotes.ts", "sha256.ts", "validacao.ts"];

// Tira os comentários (de linha e de bloco), para não acusar a palavra que só aparece escrita num comentário.
const semComentarios = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

/** Motivos pelos quais o código de `src` não pode ir ao navegador; lista vazia = ok. */
export function problemasDeNode(src: string): string[] {
  const codigo = semComentarios(src);
  const ps: string[] = [];
  if (/(?:from|import)\s*\(?\s*["'](?:node:[^"']*|fs|fs\/promises|path|os|crypto|zlib|stream|stream\/promises|events|child_process|worker_threads|buffer|util|http|https|net|tls|url|v8|vm)["']/.test(codigo)) ps.push("importa módulo de Node");
  if (/\brequire\s*\(/.test(codigo)) ps.push("usa require");
  if (/\bBuffer\b/.test(codigo)) ps.push("usa Buffer");
  if (/\bprocess\s*\./.test(codigo) || /\bprocess\b\s*[,)\];]/.test(codigo)) ps.push("usa process");
  return ps;
}

function arquivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === "__tests__" ? [] : e.isDirectory() ? arquivos(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));
}

describe("lib/domain/superficie: nada de Node (roda no navegador)", () => {
  it("os módulos que o comando e a tela dividem existem aqui", () => {
    const nomes = readdirSync(RAIZ);
    for (const n of ESPERADOS) expect(nomes, n).toContain(n);
  });

  it.each(arquivos(RAIZ).map((f) => [f.slice(RAIZ.length + 1), f]))("%s", (_nome, f) => {
    expect(problemasDeNode(readFileSync(f, "utf8"))).toEqual([]);
  });

  it("o detector pega o que deve pegar (e ignora comentário)", () => {
    expect(problemasDeNode('import { createHash } from "node:crypto";')).toHaveLength(1);
    expect(problemasDeNode('import { x } from "zlib";')).toHaveLength(1);
    expect(problemasDeNode("const b = Buffer.from(x);")).toEqual(["usa Buffer"]);
    expect(problemasDeNode("process.exit(1)")).toEqual(["usa process"]);
    expect(problemasDeNode("// usa Buffer e node:fs\nconst a = 1; /* process.exit */")).toEqual([]);
    expect(problemasDeNode('const a = b.indexOf("process");')).toEqual([]);
  });
});
