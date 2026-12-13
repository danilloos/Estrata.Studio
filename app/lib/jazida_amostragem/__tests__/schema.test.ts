import { describe, it, expect } from "vitest";
import { calcularGuardarAte, MALHA_FORM_SCHEMA, AMOSTRA_FORM_SCHEMA } from "../schema";

describe("T-126 calcularGuardarAte", () => {
  it("soma 1 ano à data de coleta (fatiamento de string, não new Date(iso) — armadilha T-102)", () => {
    expect(calcularGuardarAte("2026-09-08")).toBe("2027-09-08");
  });

  it("lida com 29/fev bissexto caindo em ano não-bissexto", () => {
    // 2028 é bissexto; 2029 não é — dia normaliza pro dia válido do JS Date
    expect(calcularGuardarAte("2028-02-29")).toBe("2029-03-01");
  });
});

describe("T-126 MALHA_FORM_SCHEMA", () => {
  it("aceita payload válido com raio default", () => {
    const parsed = MALHA_FORM_SCHEMA.safeParse({
      jazida_id: "11111111-1111-1111-1111-111111111111",
      codigo_base: "M1",
      latitude: -19.9,
      longitude: -44.1,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.raio_m).toBe(30);
  });

  it("rejeita latitude fora do intervalo", () => {
    const parsed = MALHA_FORM_SCHEMA.safeParse({
      jazida_id: "11111111-1111-1111-1111-111111111111",
      codigo_base: "M1",
      latitude: 200,
      longitude: -44.1,
    });
    expect(parsed.success).toBe(false);
  });
});

describe("T-126 AMOSTRA_FORM_SCHEMA", () => {
  it("aceita payload válido", () => {
    const parsed = AMOSTRA_FORM_SCHEMA.safeParse({
      ponto_coleta_camada_id: "11111111-1111-1111-1111-111111111111",
      massa_kg: "65",
      numero_lacre: "L-001",
      finalidade: "contraprova",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejeita massa abaixo de 60kg", () => {
    const parsed = AMOSTRA_FORM_SCHEMA.safeParse({
      ponto_coleta_camada_id: "11111111-1111-1111-1111-111111111111",
      massa_kg: "45",
      numero_lacre: "L-001",
      finalidade: "ensaio",
    });
    expect(parsed.success).toBe(false);
  });

  it("massa vazia é aceita (opcional — nem toda pesagem é feita em campo)", () => {
    const parsed = AMOSTRA_FORM_SCHEMA.safeParse({
      ponto_coleta_camada_id: "11111111-1111-1111-1111-111111111111",
      massa_kg: "",
      numero_lacre: "L-001",
      finalidade: "ensaio",
    });
    expect(parsed.success).toBe(true);
  });
});
