/**
 * Testes das regras normativas do ensaio de campo (T-30).
 *
 * Cobertura:
 *   - calcGcPercent: casos normais, densidades ausentes, divisão por zero
 *   - avaliarR5: conforme/reprovado na meta default (97%) e custom
 *
 * Autoridade normativa:
 *   R3 [regra da espessura], R4 [regra do teor por %RAP], R5 [DNIT 031/2024-ES]
 *   Spec: SPECS-Pavicycle.studio.md §M4 §4.
 */

import { describe, it, expect } from "vitest";
import {
  calcGcPercent,
  avaliarR5,
  META_GC_PERCENT_DEFAULT,
} from "../regras";

describe("calcGcPercent", () => {
  it("calcula GC para densidades válidas", () => {
    // 2.350 / 2.400 × 100 = 97.917
    expect(calcGcPercent(2.35, 2.4)).toBeCloseTo(97.917, 2);
  });

  it("retorna 100 quando densidades iguais", () => {
    expect(calcGcPercent(2.4, 2.4)).toBeCloseTo(100, 5);
  });

  it("retorna null quando densidade do CP é null", () => {
    expect(calcGcPercent(null, 2.4)).toBeNull();
  });

  it("retorna null quando densidade de dosagem é null", () => {
    expect(calcGcPercent(2.35, null)).toBeNull();
  });

  it("retorna null quando densidade de dosagem é zero (evita NaN)", () => {
    expect(calcGcPercent(2.35, 0)).toBeNull();
  });

  it("retorna null quando ambas ausentes", () => {
    expect(calcGcPercent(undefined, undefined)).toBeNull();
  });

  it("calcula GC acima de 100 (sobre-compactação)", () => {
    // 2.45 / 2.40 × 100 = 102.083
    expect(calcGcPercent(2.45, 2.4)).toBeCloseTo(102.083, 2);
  });
});

describe("avaliarR5", () => {
  it("conforme quando GC >= meta default (97)", () => {
    const r = avaliarR5(98);
    expect(r.conforme).toBe(true);
    expect(r.meta).toBe(META_GC_PERCENT_DEFAULT);
  });

  it("conforme quando GC exatamente na meta", () => {
    expect(avaliarR5(97).conforme).toBe(true);
  });

  it("reprovado quando GC abaixo da meta", () => {
    expect(avaliarR5(96.5).conforme).toBe(false);
  });

  it("reprovado quando GC é null (sem dado)", () => {
    const r = avaliarR5(null);
    expect(r.conforme).toBe(false);
    expect(r.gcPercent).toBeNull();
  });

  it("respeita meta customizada", () => {
    expect(avaliarR5(95, 95).conforme).toBe(true);
    expect(avaliarR5(94.9, 95).conforme).toBe(false);
  });
});
