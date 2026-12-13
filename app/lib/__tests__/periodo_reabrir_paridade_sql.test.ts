/**
 * Paridade TypeScript × banco da reabertura de período: saídas do status `fechado` e mínimo da justificativa,
 * ambos no gatilho `fn_periodo_medicao_immutable`.
 */
import { describe, it, expect } from "vitest";
import { JUSTIFICATIVA_MIN, PERIODO_TRANSICOES } from "@/lib/trecho/status";
import { corpoDaFuncao } from "./base_sql";

const trigger = corpoDaFuncao("fn_periodo_medicao_immutable");

describe("reabrir período TypeScript × banco", () => {
  it("saídas de fechado = cancelado e aberto", () => {
    const noBanco = [...trigger.matchAll(/new\.status = '(\w+)'/g)].map((m) => m[1]).sort();
    expect(noBanco).toEqual([...PERIODO_TRANSICOES.fechado].sort());
  });

  it("mínimo da justificativa", () => {
    const m = /length\(v_just\)\s*<\s*(\d+)/.exec(trigger);
    expect(m && Number(m[1])).toBe(JUSTIFICATIVA_MIN);
  });
});
