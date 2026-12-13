import { describe, it, expect } from "vitest";
import { CODIGO_USINA_REGEX, codigoUsinaValido, normalizarCodigoUsina, sugerirCodigoUsina } from "./codigo";

describe("sugerirCodigoUsina", () => {
  it("uma palavra: primeiras 6 letras", () => {
    expect(sugerirCodigoUsina("Betunel")).toBe("BETUNE");
  });
  it("ignora 'Usina' e conectivos; junta 3 letras de cada palavra", () => {
    expect(sugerirCodigoUsina("Usina Central Sul")).toBe("CENSUL");
    expect(sugerirCodigoUsina("Usina de Feira de Santana")).toBe("FEISAN");
  });
  it("tira acento e símbolos", () => {
    expect(sugerirCodigoUsina("Usina São João")).toBe("SAOJOA");
  });
  it("nome curto devolve o que há (a validação recusa < 3)", () => {
    expect(sugerirCodigoUsina("AB")).toBe("AB");
    expect(codigoUsinaValido("AB")).toBe(false);
  });
  it("nome vazio ou só ruído devolve vazio", () => {
    expect(sugerirCodigoUsina("")).toBe("");
    expect(sugerirCodigoUsina("Usina")).toBe("");
  });
  it("o resultado sempre casa com a regra quando tem 3+ letras", () => {
    for (const n of ["Usina Alfa 2", "Pavi-Sul Ltda", "CBUQ Norte Bahia"]) {
      expect(sugerirCodigoUsina(n)).toMatch(CODIGO_USINA_REGEX);
    }
  });
});

describe("normalizarCodigoUsina / codigoUsinaValido", () => {
  it("caixa alta e sem espaços", () => {
    expect(normalizarCodigoUsina(" ab-c1 ")).toBe("ABC1");
  });
  it("3 a 6 letras ou números", () => {
    expect(codigoUsinaValido("ABC")).toBe(true);
    expect(codigoUsinaValido("AB12CD")).toBe(true);
    expect(codigoUsinaValido("ABCDEFG")).toBe(false);
    expect(codigoUsinaValido("ab1")).toBe(false);
  });
});
