/**
 * Defeito achado na conferência visual da conta de ligante: a regra que gruda o botão de gravar no rodapé do painel flutuante
 * pintava de papel o último filho do <form>. Quando esse filho é o próprio botão, o azul sumia: texto branco em fundo branco.
 * O fundo de papel é só para a caixa que envolve os botões.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const css = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
const regras = [...css.matchAll(/^(\[data-form-panel-corpo\] form > :last-child[^{]*)\{([^}]*)\}/gm)].map((m) => ({ seletor: m[1].trim(), corpo: m[2] }));

function casa(seletor: string, html: string): boolean {
  document.body.innerHTML = `<div data-form-panel-corpo><form><p>campo</p>${html}</form></div>`;
  return document.querySelector("form")!.lastElementChild!.matches(seletor);
}
const BOTAO = `<button type="submit">Gravar</button>`;
const CAIXA = `<div>${BOTAO}</div>`;

describe("botão de gravar no rodapé do painel flutuante", () => {
  it("botão solto gruda no rodapé e mantém a cor dele", () => {
    const doBotao = regras.filter((r) => casa(r.seletor, BOTAO));
    expect(doBotao.some((r) => /position:\s*sticky/.test(r.corpo))).toBe(true);
    expect(doBotao.filter((r) => /background/.test(r.corpo))).toEqual([]);
  });

  it("caixa de botões gruda no rodapé com fundo de papel", () => {
    const daCaixa = regras.filter((r) => casa(r.seletor, CAIXA)).map((r) => r.corpo).join("\n");
    expect(daCaixa).toMatch(/position:\s*sticky/);
    expect(daCaixa).toMatch(/background:\s*var\(--color-paper\)/);
  });
});
