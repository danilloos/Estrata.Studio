import { describe, expect, it } from "vitest";
import { densidadeKgm3 } from "../densidade";

describe("densidadeKgm3: densidade a 20 °C em kg/m³", () => {
  it("aceita kg/m³ e o valor do certificado em g/cm³", () => {
    expect(densidadeKgm3(1010)).toBe(1010);
    expect(densidadeKgm3(1.01)).toBe(1010);
    expect(densidadeKgm3(1.0105)).toBe(1010.5);
    expect(densidadeKgm3(1010.44)).toBe(1010.4);
  });

  it("aceita os limites e recusa o que passa deles", () => {
    expect(densidadeKgm3(900)).toBe(900);
    expect(densidadeKgm3(1100)).toBe(1100);
    for (const fora of [899.9, 1100.1, 0, -1010, 10.1, NaN]) expect(densidadeKgm3(fora), String(fora)).toBeNull();
  });
});
