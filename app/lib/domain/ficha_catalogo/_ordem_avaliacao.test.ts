/**
 * Guarda de ordem de avaliação das fórmulas do catálogo (T-182, revisão final).
 *
 * `calcular` avalia `spec.formulas` em uma única passada, na ordem declarada:
 * uma fórmula que lê o `output` de outra declarada DEPOIS recebe `undefined`
 * e devolve null em silêncio. FE20 e FE33 já tiveram fórmulas reordenadas
 * por isso; este teste impede a regressão em qualquer FE e variante.
 */
import { describe, it, expect } from "vitest";
import { FICHA_CATALOG } from "./index";
import { getSpec } from "./_helpers";
import type { Formula } from "./_types";

/** Leituras de output declaradas antes da fórmula produtora: `FE.id ← output`. */
function leiturasForaDeOrdem(rotulo: string, formulas: readonly Formula[]): string[] {
  const indicePorOutput = new Map(formulas.map((f, i) => [f.output, i]));
  const erros: string[] = [];
  formulas.forEach((f, i) => {
    for (const v of f.vars) {
      const produtora = indicePorOutput.get(v.campo);
      if (produtora !== undefined && produtora >= i) {
        erros.push(`${rotulo}.${f.id} ← ${v.campo}`);
      }
    }
  });
  return erros;
}

describe("catálogo — ordem de avaliação das fórmulas", () => {
  it("toda fórmula lê só outputs de fórmulas declaradas antes (base e variantes)", () => {
    const erros: string[] = [];
    for (const [feCode, spec] of Object.entries(FICHA_CATALOG)) {
      erros.push(...leiturasForaDeOrdem(feCode, spec.formulas));
      for (const variante of spec.variantes ?? []) {
        if (!variante.overrides.formulas) continue;
        const efetiva = getSpec(feCode, variante.code);
        if (!efetiva) throw new Error(`${feCode}/${variante.code} sem spec efetiva`);
        erros.push(...leiturasForaDeOrdem(`${feCode}/${variante.code}`, efetiva.formulas));
      }
    }
    expect(erros).toEqual([]);
  });

  it("a guarda detecta inversão (FE19 com fórmulas em ordem reversa)", () => {
    const reversa = [...FICHA_CATALOG.FE19.formulas].reverse();
    expect(leiturasForaDeOrdem("FE19", reversa)).toContain("FE19.FE19_dui_status ← dui_pct");
  });
});
