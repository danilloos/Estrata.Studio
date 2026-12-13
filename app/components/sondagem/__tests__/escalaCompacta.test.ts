import { describe, it, expect } from "vitest";
import { escalaCompacta, passoRotuloCompacto, ROTULO_PROF_MIN_PX } from "@/components/sondagem/escalaCompacta";

describe("passoRotuloCompacto", () => {
  it("usa passos redondos (1, 2, 5, 10, 20…) com rótulos a pelo menos 18 px", () => {
    expect(ROTULO_PROF_MIN_PX).toBe(18);
    expect(passoRotuloCompacto(40)).toBe(1);
    expect(passoRotuloCompacto(20)).toBe(1);
    expect(passoRotuloCompacto(9)).toBe(2);
    expect(passoRotuloCompacto(8)).toBe(5); // furo de 35 m: 8 px/m, 2 m = 16 px < 18
    expect(passoRotuloCompacto(1)).toBe(20);
  });
  it("vale para toda a faixa da escala compacta", () => {
    for (let ppm = 8; ppm <= 40; ppm += 0.5) expect(passoRotuloCompacto(ppm) * ppm).toBeGreaterThanOrEqual(18);
  });
  it("combina com escalaCompacta de furo fundo", () => {
    expect(passoRotuloCompacto(escalaCompacta(35.58))).toBe(5);
  });
});
