/**
 * Defeito antigo (r5 N2): `.animate-page-enter` usa `both` e o `template.tsx`
 * envolve toda tela. O quadro final (`transform: translateY(0)`) fica gravado e
 * o wrapper vira bloco de contenção de todo `position: fixed` dentro dele: o
 * painel flutuante centra no meio da PÁGINA (alta), não da janela, e o topo sai
 * da tela. Sem `forwards`/`both` o transform some ao fim da animação.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("animate-page-enter", () => {
  it("não mantém o transform final (sem fill-mode forwards/both)", () => {
    const css = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const bloco = css.match(/\.animate-page-enter\s*\{[\s\S]*?\n\}/);
    expect(bloco).not.toBeNull();
    const linha = bloco![0].match(/animation:\s*page-enter[^;]*;/);
    expect(linha).not.toBeNull();
    expect(linha![0]).not.toMatch(/\b(both|forwards)\b/);
  });
});
