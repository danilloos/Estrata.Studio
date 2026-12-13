/**
 * Guarda transversal: `formula_tex` nunca contém caractere de controle.
 *
 * Em string JS, `\f`, `\t`, `\b`, `\v`, `\r`, `\n` viram form feed/tab/backspace/etc.
 * (um `\frac` ou `\text` com barra simples quebra o LaTeX em silêncio). Toda barra do
 * LaTeX deve ser dobrada no fonte (`\frac`).
 *
 * Varre `spec.formulas` e, desde a revisão final T-187, também as colunas de
 * `logRowsConfig` (fichas de log — FE18/FE24 — têm `formula_tex` por coluna).
 */
import { describe, it, expect } from "vitest";
import { FICHA_CATALOG } from "./index";
import type { FichaSpec } from "./_types";

const CONTROL = /[\f\t\b\v\r\n]/;

function texRuins(spec: FichaSpec): string[] {
  const formulas = spec.formulas
    .filter((f) => f.formula_tex && CONTROL.test(f.formula_tex))
    .map((f) => f.id);
  const colunas = [...spec.atributos, ...spec.resultado_bruto].flatMap((c) =>
    (c.logRowsConfig?.colunas ?? [])
      .filter((col) => col.formula_tex && CONTROL.test(col.formula_tex))
      .map((col) => `${c.name}.${col.name}`),
  );
  return [...formulas, ...colunas];
}

describe("catálogo — formula_tex sem caracteres de controle", () => {
  for (const [code, spec] of Object.entries(FICHA_CATALOG)) {
    it(`${code}: nenhum formula_tex (fórmulas e colunas de log) com \f \t \b \v \r \n`, () => {
      expect(texRuins(spec)).toEqual([]);
    });
  }

  it("a varredura pega formula_tex ruim em coluna de log", () => {
    const fe24 = FICHA_CATALOG.FE24;
    const campo = [...fe24.atributos, ...fe24.resultado_bruto].find((c) => c.logRowsConfig)!;
    const cfg = campo.logRowsConfig!;
    const ruim: FichaSpec = {
      ...fe24,
      resultado_bruto: [
        {
          ...campo,
          logRowsConfig: { ...cfg, colunas: [{ ...cfg.colunas[0], formula_tex: "\frac{a}{b}" }] },
        },
      ],
    };
    expect(texRuins(ruim)).toEqual([`${campo.name}.${cfg.colunas[0].name}`]);
  });
});
