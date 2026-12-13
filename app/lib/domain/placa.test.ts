import { describe, it, expect } from "vitest";
import { PLACA_REGEX, PLACA_MENSAGEM, formatarPlaca, normalizarPlaca, placaValida } from "./placa";

describe("normalizarPlaca", () => {
  it("põe em maiúsculas e tira hífen, espaço e símbolos", () => {
    expect(normalizarPlaca(" abc-1234 ")).toBe("ABC1234");
    expect(normalizarPlaca("abc 1d23")).toBe("ABC1D23");
    expect(normalizarPlaca("abc.1d-23")).toBe("ABC1D23");
  });
  it("entrada vazia ou nula vira texto vazio", () => {
    expect(normalizarPlaca("")).toBe("");
    expect(normalizarPlaca(null)).toBe("");
    expect(normalizarPlaca(undefined)).toBe("");
  });
});

describe("placaValida", () => {
  it("aceita o formato antigo AAA0000 e o Mercosul AAA0A00", () => {
    expect(placaValida("ABC1234")).toBe(true);
    expect(placaValida("ABC1D23")).toBe(true);
  });
  it("aceita entrada solta (minúscula, hífen, espaço)", () => {
    expect(placaValida("abc-1234")).toBe(true);
    expect(placaValida(" abc 1d23 ")).toBe(true);
  });
  it("recusa tamanho, ordem e caractere errados", () => {
    expect(placaValida("AB12345")).toBe(false);
    expect(placaValida("ABCD123")).toBe(false);
    expect(placaValida("ABC12D3")).toBe(false);
    expect(placaValida("ABC123")).toBe(false);
    expect(placaValida("ABC12345")).toBe(false);
    expect(placaValida("")).toBe(false);
    expect(placaValida(null)).toBe(false);
  });
});

describe("formatarPlaca", () => {
  it("formato antigo ganha hífen: ABC-1234", () => {
    expect(formatarPlaca("abc1234")).toBe("ABC-1234");
  });
  it("Mercosul não tem hífen: ABC1D23", () => {
    expect(formatarPlaca("abc-1d23")).toBe("ABC1D23");
  });
  it("placa inválida volta normalizada, sem erro", () => {
    expect(formatarPlaca("xx 12")).toBe("XX12");
    expect(formatarPlaca(null)).toBe("");
  });
});

describe("PLACA_REGEX", () => {
  it("vale para a placa já normalizada e traz a frase de erro", () => {
    expect(PLACA_REGEX.test("ABC1D23")).toBe(true);
    expect(PLACA_REGEX.test("abc1d23")).toBe(false);
    expect(PLACA_MENSAGEM).toContain("ABC1234");
  });
});
