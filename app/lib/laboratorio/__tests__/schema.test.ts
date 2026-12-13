import { describe, it, expect } from "vitest";

/**
 * Refine lat/lng do Laboratório (T-154 — campos novos opcionais que
 * alimentam a camada `laboratorios` do /mapas). Contrato: ambos ou nenhum,
 * com ranges geográficos válidos.
 */

import { LABORATORIO_FORM_SCHEMA } from "../schema";

const BASE_VALIDA = {
  nome: "Lab Central",
  cnpj: "",
  tipo_dono: "concessionaria",
  tipos_ensaio: [],
  ativo: true,
} as const;

describe("LABORATORIO_FORM_SCHEMA — latitude/longitude", () => {
  it("ambos informados e válidos: passa", () => {
    const parsed = LABORATORIO_FORM_SCHEMA.safeParse({
      ...BASE_VALIDA,
      latitude: -23.55,
      longitude: -46.63,
    });

    expect(parsed.success).toBe(true);
  });

  it("nenhum informado: passa (campos opcionais)", () => {
    const parsed = LABORATORIO_FORM_SCHEMA.safeParse(BASE_VALIDA);

    expect(parsed.success).toBe(true);
  });

  it("só latitude: falha no refine com path latitude e mensagem de par", () => {
    const parsed = LABORATORIO_FORM_SCHEMA.safeParse({
      ...BASE_VALIDA,
      latitude: -23.55,
    });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const issue = parsed.error.issues.find((i) => i.path.includes("latitude"));
      expect(issue?.message).toMatch(/juntos/);
    }
  });

  it("só longitude: mesma falha de par", () => {
    const parsed = LABORATORIO_FORM_SCHEMA.safeParse({
      ...BASE_VALIDA,
      longitude: -46.63,
    });

    expect(parsed.success).toBe(false);
  });

  it("latitude 91: rejeita pelo range, não pelo refine", () => {
    const parsed = LABORATORIO_FORM_SCHEMA.safeParse({
      ...BASE_VALIDA,
      latitude: 91,
      longitude: -46.63,
    });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => /máxima 90/.test(i.message))).toBe(true);
    }
  });

  it("longitude -181: rejeita pelo range", () => {
    const parsed = LABORATORIO_FORM_SCHEMA.safeParse({
      ...BASE_VALIDA,
      latitude: -23.55,
      longitude: -181,
    });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => /mínima -180/.test(i.message))).toBe(true);
    }
  });

  it("strings vazias (FormData) viram null nos dois lados: passa", () => {
    const parsed = LABORATORIO_FORM_SCHEMA.safeParse({
      ...BASE_VALIDA,
      latitude: "",
      longitude: "",
    });

    expect(parsed.success).toBe(true);
  });
});
