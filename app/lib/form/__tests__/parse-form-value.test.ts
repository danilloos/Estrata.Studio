import { describe, it, expect } from "vitest";
import {
  parseFormNumber,
  parseGeoCapturaFromForm,
  parseNumeroPtBr,
} from "../parse-form-value";

function buildFormData(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}

describe("parseGeoCapturaFromForm", () => {
  it("extrai lat/lng quando presentes", () => {
    const fd = buildFormData({ capturado_lat: "-23.5", capturado_lng: "-46.6" });
    expect(parseGeoCapturaFromForm(fd)).toEqual({ lat: -23.5, lng: -46.6 });
  });

  it("retorna null quando ausentes", () => {
    const fd = new FormData();
    expect(parseGeoCapturaFromForm(fd)).toEqual({ lat: null, lng: null });
  });

  it("aceita vírgula decimal pt-BR", () => {
    const fd = buildFormData({ capturado_lat: "-23,5", capturado_lng: "-46,6" });
    expect(parseGeoCapturaFromForm(fd)).toEqual({ lat: -23.5, lng: -46.6 });
  });
});

// T-197: "1.234,5" virava 1.2345 (só a 1ª vírgula era trocada e o ponto de
// milhar ficava como decimal).
describe("parseNumeroPtBr (T-197)", () => {
  it.each([
    ["3,5", 3.5],
    ["3.5", 3.5],
    ["1.234,5", 1234.5],
    ["1.234.567,89", 1234567.89],
    ["1.234.567", 1234567],
    ["-12,345678", -12.345678],
    ["-12.345678", -12.345678],
    ["3,", 3],
    [",5", 0.5],
    [" 42 ", 42],
    ["0", 0],
  ])("%s → %s", (raw, esperado) => {
    expect(parseNumeroPtBr(raw)).toBe(esperado);
  });

  it("vazio → null", () => {
    expect(parseNumeroPtBr("")).toBeNull();
    expect(parseNumeroPtBr("   ")).toBeNull();
  });

  it.each(["abc", "1,2,3", "12,34.5", "1.23,4", "-", "1e5", "1 234"])(
    "%s é inválido (NaN), nunca um número trocado",
    (raw) => {
      expect(Number.isNaN(parseNumeroPtBr(raw))).toBe(true);
    }
  );

  it("parseFormNumber usa a mesma regra", () => {
    expect(parseFormNumber("1.234,5")).toBe(1234.5);
    expect(parseFormNumber("abc")).toBeUndefined();
  });
});
