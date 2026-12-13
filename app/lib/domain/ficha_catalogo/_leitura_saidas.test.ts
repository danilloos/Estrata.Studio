import { describe, it, expect } from "vitest";
import { FICHA_CATALOG } from "./index";
import { getSpec } from "./_helpers";
import type { FichaSpec } from "./_types";
import { palavraDaSaida } from "./_rotulos";

/** T-283 F8 (D-C): toda saída 1/0 do catálogo é lida por palavra, igual na tela, no laudo e no Excel. */

/** Todas as specs do catálogo, cada variante como spec própria. */
function todasAsSpecs(): { fe: string; variante: string; spec: FichaSpec }[] {
  const out: { fe: string; variante: string; spec: FichaSpec }[] = [];
  for (const fe of Object.keys(FICHA_CATALOG)) {
    const base = FICHA_CATALOG[fe];
    out.push({ fe, variante: "", spec: base });
    for (const v of base.variantes ?? []) out.push({ fe, variante: v.code, spec: getSpec(fe, v.code)! });
  }
  return out;
}

/** Fórmula cujo valor só pode ser 0 ou 1 (condição que termina em "? 1 : 0" ou "? 0 : 1"). */
const ehTernarioBinario = (expr: string) => /\?\s*1\s*:\s*0\s*$/.test(expr.trim()) || /\?\s*0\s*:\s*1\s*$/.test(expr.trim());

describe("palavraDaSaida", () => {
  it("status vira Aprovado, Reprovado ou —", () => {
    expect(palavraDaSaida("fe17_status", 1)).toBe("Aprovado");
    expect(palavraDaSaida("fe17_status", 0)).toBe("Reprovado");
    expect(palavraDaSaida("fe17_status", null)).toBe("—");
  });
  it("pergunta sim/não vira Sim, Não ou —", () => {
    expect(palavraDaSaida("fc_atendido", 1)).toBe("Sim");
    expect(palavraDaSaida("fc_atendido", 0)).toBe("Não");
    expect(palavraDaSaida("fc_atendido", undefined)).toBe("—");
  });
  it("número comum fica sem palavra", () => {
    expect(palavraDaSaida("umidade_otima", -23.99)).toBeNull();
  });
});

describe("catálogo: nenhuma saída 1/0 fica sem palavra", () => {
  for (const { fe, variante, spec } of todasAsSpecs()) {
    it(`${fe} ${variante}`.trim(), () => {
      const sem: string[] = [];
      for (const f of spec.formulas) {
        const binaria = ehTernarioBinario(f.formula_expr) || f.output.startsWith("contagem_ok");
        if (binaria && (palavraDaSaida(f.output, 0) === null || palavraDaSaida(f.output, 1) === null)) sem.push(f.output);
      }
      expect(sem).toEqual([]);
    });
  }
});
