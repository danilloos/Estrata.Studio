import { describe, it, expect } from "vitest";
import { AJUSTE_RAP_FORM_SCHEMA, buildAjusteRapInsert } from "../schema";

const OBRA_ID = "obra-1";
const USINA_ID = "usina-1";

function validValues(overrides: Record<string, unknown> = {}) {
  return { modo: "entrada", quantidade_m3: 12.5, motivo: "Inventário do pátio", ...overrides };
}

describe("AJUSTE_RAP_FORM_SCHEMA", () => {
  it("aceita payload válido", () => {
    expect(AJUSTE_RAP_FORM_SCHEMA.safeParse(validValues()).success).toBe(true);
  });

  it("rejeita quantidade_m3 <= 0", () => {
    const parsed = AJUSTE_RAP_FORM_SCHEMA.safeParse(validValues({ quantidade_m3: 0 }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita quantidade_m3 não numérica", () => {
    const parsed = AJUSTE_RAP_FORM_SCHEMA.safeParse(validValues({ quantidade_m3: "12,5" }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita modo fora do enum", () => {
    const parsed = AJUSTE_RAP_FORM_SCHEMA.safeParse(validValues({ modo: "estorno" }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita motivo vazio", () => {
    const parsed = AJUSTE_RAP_FORM_SCHEMA.safeParse(validValues({ motivo: "   " }));
    expect(parsed.success).toBe(false);
  });
});

describe("buildAjusteRapInsert", () => {
  it("modo entrada → delta positivo", () => {
    expect(
      buildAjusteRapInsert(
        { modo: "entrada", quantidade_m3: 12.5, motivo: "Inventário do pátio" },
        OBRA_ID,
        USINA_ID
      )
    ).toEqual({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      quantidade_m3: 12.5,
      motivo: "Inventário do pátio",
    });
  });

  it("modo saida → delta negativo (força módulo)", () => {
    const payload = buildAjusteRapInsert(
      { modo: "saida", quantidade_m3: 7, motivo: "Perda por umidade" },
      OBRA_ID,
      USINA_ID
    );
    expect(payload.quantidade_m3).toBe(-7);
  });
});
