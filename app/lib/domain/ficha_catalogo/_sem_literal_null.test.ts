import { describe, it, expect } from "vitest";
import { FICHA_CATALOG } from "./index";

// O _safe_eval não tem literal `null`: `cond ? 1 : null` devolve NaN, não null
// (achado na FE04, T-227 S3b). Para "sem valor", use `0 / 0` (divisão por zero
// devolve null) ou deixe a entrada ausente propagar.
describe("fórmulas do catálogo — sem literal null", () => {
  it("nenhuma formula_expr de ficha ou de linha de registro usa o identificador null", () => {
    const ofensoras: string[] = [];
    for (const spec of Object.values(FICHA_CATALOG)) {
      for (const f of spec.formulas) if (/\bnull\b/.test(f.formula_expr)) ofensoras.push(`${spec.fe_code}:${f.output}`);
      for (const c of spec.resultado_bruto) {
        for (const col of c.logRowsConfig?.colunas ?? []) {
          if (col.formula_expr && /\bnull\b/.test(col.formula_expr)) ofensoras.push(`${spec.fe_code}:${c.name}.${col.name}`);
        }
      }
    }
    expect(ofensoras).toEqual([]);
  });
});
