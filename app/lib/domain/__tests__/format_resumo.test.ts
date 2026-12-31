import { describe, it, expect } from "vitest";
import { formatDecimalAte } from "../format";

/** D-03c: valor do resumo da ficha em pt-BR (vírgula), até N casas, sem zeros à direita. */
describe("formatDecimalAte", () => {
  it.each([
    [65, "65"],
    [1.5, "1,5"],
    [59.3333, "59,3333"],
    [0.218, "0,218"],
    [1.23456, "1,2346"],
    [1234.5, "1.234,5"],
    [-0.5, "-0,5"],
    [0, "0"],
  ])("%s -> %s", (v, esperado) => {
    expect(formatDecimalAte(v)).toBe(esperado);
  });

  it("casas configuráveis e não finito vira travessão", () => {
    expect(formatDecimalAte(1.23456, 2)).toBe("1,23");
    expect(formatDecimalAte(-0.00001)).toBe("0");
    expect(formatDecimalAte(-0.004, 2)).toBe("0");
    expect(formatDecimalAte(-0.05, 2)).toBe("-0,05");
    expect(formatDecimalAte(Number.NaN)).toBe("—");
    expect(formatDecimalAte(Number.POSITIVE_INFINITY)).toBe("—");
  });
});
