import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * `<Link>` do Next busca o destino antes do clique (prefetch). Apontado para uma rota de API,
 * isso EXECUTA a rota ao abrir a tela: no Next 16 os botões "Exportar Excel/PDF" da ficha geravam
 * o arquivo a cada abertura e gastavam o limite de exportações por minuto (ensaio de navegador de
 * 2026-12-14). Endereço `/api/...` usa `<a>` comum.
 *
 * Guarda: nenhum `<Link>` do app, fora de teste, tem `href` começando em `/api/`.
 */
const RAIZ = join(__dirname, "..", "..");
const PULAR = new Set(["node_modules", ".next", "__tests__", "coverage", ".git"]);

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    if (PULAR.has(nome)) return [];
    const caminho = join(dir, nome);
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });
}

// <Link ... href="/api/..."> ou href={`/api/...`} ou href={"/api/..."}, inclusive em várias linhas.
const LINK_PARA_API = /<Link\b[^>]*?\bhref=\{?\s*["'`]\/api\//;

describe("links para rotas de API", () => {
  it("nenhum <Link> aponta para /api/ (o prefetch executaria a rota)", () => {
    const achados = arquivos(RAIZ)
      .filter((f) => /\.tsx$/.test(f) && !/\.test\.tsx$/.test(f))
      .filter((f) => LINK_PARA_API.test(readFileSync(f, "utf8")))
      .map((f) => relative(RAIZ, f));
    expect(achados).toEqual([]);
  });
});
