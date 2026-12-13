import { describe, it, expect } from "vitest";
import { lerNumero, lerKm, lerSimNao, lerRodovia } from "@/lib/domain/malha/numeros";

describe("T-169 f2 lerNumero — número pt-BR do KMZ (§2)", () => {
  it.each([
    ["83,900", 83.9],
    ["83.900", 83.9],
    ["614,7 m", 614.7],
    ["-370,6 m", -370.6],
    ["1.234,5", 1234.5],
    ["  12 ", 12],
  ])("%s → %s", (entrada, esperado) => {
    expect(lerNumero(entrada)).toBe(esperado);
  });

  it.each(["—", "", "   ", "abc", "Ano 5", undefined])("%s → null (ausente ou ilegível)", (entrada) => {
    expect(lerNumero(entrada)).toBeNull();
  });
});

describe("T-169 f2 lerKm — aceita vírgula, ponto e estaca 000+000", () => {
  it.each([
    ["422+500", 422.5],
    ["91+860", 91.86],
    ["0+000", 0],
    ["422,500", 422.5],
    ["519.338", 519.338],
  ])("%s → %s", (entrada, esperado) => {
    expect(lerKm(entrada)).toBe(esperado);
  });

  it("estaca com metros fora de 0..999 é ilegível", () => {
    expect(lerKm("12+1500")).toBeNull();
  });

  it("km negativo é ilegível", () => {
    expect(lerKm("-3,000")).toBeNull();
  });
});

describe("T-169 f2 lerSimNao", () => {
  it("Sim/Não viram boolean; o resto é null", () => {
    expect(lerSimNao("Sim")).toBe(true);
    expect(lerSimNao("não")).toBe(false);
    expect(lerSimNao("—")).toBeNull();
  });
});

describe("T-169 f2 lerRodovia — identidade rodovia+UF e leito coincidente (§2.1)", () => {
  it("rodovia simples", () => {
    expect(lerRodovia("BR-116/BA")).toEqual({ rodovia: "BR-116/BA", uf: "BA", coincidente: null });
  });

  it("A+B/UF: a primeira escrita é a principal, a segunda é o endereço coincidente", () => {
    expect(lerRodovia("BR-116+BR-324/BA")).toEqual({
      rodovia: "BR-116/BA",
      uf: "BA",
      coincidente: "BR-324/BA",
    });
  });

  it("sem sufixo /UF é ilegível", () => {
    expect(lerRodovia("BR-116")).toBeNull();
  });
});
