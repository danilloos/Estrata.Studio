/**
 * Regras do DESIGN.md sobre toque, foco, movimento e sinais que nenhuma outra guarda cobria.
 * Leem o código-fonte: o jsdom não calcula estilo nem gesto.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (rel: string) => fs.readFileSync(path.join(RAIZ, rel), "utf8");
const css = ler("app/globals.css");

function tsx(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(RAIZ, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name !== "__tests__") tsx(rel, acc);
    } else if (e.name.endsWith(".tsx")) acc.push(rel);
  }
  return acc;
}
const TELAS = [...tsx("app"), ...tsx("components")];
const semComentario = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("toque", () => {
  it("campo tem letra de 16px no toque (abaixo disso o iPhone aproxima a tela)", () => {
    const toque = css.slice(css.indexOf("@media (pointer: coarse)"));
    expect(toque).toMatch(/select[\s\S]*?font-size: 16px/);
  });

  it("quadros de arrastar deixam o dedo rolar: toque longo pega o cartão", () => {
    for (const f of ["app/(operacao)/minhas-tarefas/TarefasKanban.tsx", "app/(operacao)/nc/NcBoard.tsx"]) {
      const s = ler(f);
      expect(s, f).toMatch(/TouchSensor, \{ activationConstraint: \{ delay: 250/);
      expect(s, f).not.toMatch(/touch-none/);
    }
  });

  it("fechar da janela tem alvo de 44px", () => {
    expect(ler("components/ui/Modal.tsx")).toMatch(/RadixDialog\.Close\s+className="[^"]*min-h-11 min-w-11/);
  });
});

describe("foco", () => {
  it("as classes de campo não apagam o contorno de 3px e usam a borda de campo", () => {
    const s = semComentario(ler("components/ui/inputCls.ts"));
    expect(s).not.toMatch(/outline-hidden/);
    expect(s).not.toMatch(/border-(subtle|data)\b/);
  });
});

describe("movimento", () => {
  it("navegar entre páginas não anima o conteúdo", () => {
    expect(fs.existsSync(path.join(RAIZ, "app/(operacao)/template.tsx"))).toBe(false);
  });

  it("movimento reduzido troca deslize por opacidade e desliga a rolagem suave", () => {
    const i = css.indexOf("@media (prefers-reduced-motion: reduce)");
    const bloco = css.slice(i, css.indexOf("@media print"));
    expect(bloco).toMatch(/animate-panel-enter[\s\S]*?overlay-enter 150ms/);
    expect(bloco).toMatch(/scroll-behavior: auto/);
  });

  it("há regra para quem pede mais contraste", () => {
    expect(css).toMatch(/@media \(prefers-contrast: more\)/);
  });
});

describe("sinais e títulos", () => {
  it("nenhuma tela usa caractere solto como ícone", () => {
    const achados = TELAS.flatMap((f) =>
      semComentario(ler(f))
        .split("\n")
        .filter((l) => /[▾▸▴▲▼☰⚙⤢⇅‹]|^\s*←|>←|→\s*(<|"|$)|[^ ] ›\s*(<|"|$)|^\s*›\s*$/.test(l) && !/<span> → <|> → <|\{" → "\}/.test(l))
        .map((l) => `${f}: ${l.trim().slice(0, 80)}`),
    );
    expect(achados).toEqual([]);
  });

  it("título de página usa o tamanho padrão", () => {
    // Exceções: barra fina do mapa de obras e páginas de erro, que têm cabeçalho próprio.
    const EXCECOES = ["components/obras/CabecalhoObras.tsx", "app/not-found.tsx", "app/global-error.tsx"];
    const achados = TELAS.filter((f) => !EXCECOES.includes(f)).filter((f) =>
      [...ler(f).matchAll(/<h1\s+className="([^"]*)"/g)].some((m) => !m[1].includes("text-app-h1")),
    );
    expect(achados).toEqual([]);
  });
});
