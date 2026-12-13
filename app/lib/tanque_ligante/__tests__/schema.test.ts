import { describe, it, expect } from "vitest";
import {
  TANQUE_LIGANTE_FORM_SCHEMA,
  buildTanqueLiganteInsert,
  calcNivelPct,
  type TanqueLiganteFormValues,
} from "../schema";

const OBRA_ID = "11111111-1111-1111-1111-111111111111";
const USINA_ID = "22222222-2222-2222-2222-222222222222";
const LIGANTE_ID = "33333333-3333-3333-3333-333333333333";

function baseValues(overrides: Partial<TanqueLiganteFormValues> = {}): TanqueLiganteFormValues {
  return {
    ligante_id: LIGANTE_ID,
    codigo: "TQ-01",
    capacidade_m3: 50,
    ...overrides,
  };
}

describe("TANQUE_LIGANTE_FORM_SCHEMA", () => {
  it("aceita payload mínimo válido (sem densidade/observação)", () => {
    expect(TANQUE_LIGANTE_FORM_SCHEMA.safeParse(baseValues()).success).toBe(true);
  });

  it("aceita densidade e observação opcionais", () => {
    const parsed = TANQUE_LIGANTE_FORM_SCHEMA.safeParse(
      baseValues({ densidade_estoque_kgm3: 1020, observacao: "Tanque novo" })
    );
    expect(parsed.success).toBe(true);
  });

  it("rejeita ligante_id fora do formato UUID", () => {
    const parsed = TANQUE_LIGANTE_FORM_SCHEMA.safeParse(baseValues({ ligante_id: "nao-uuid" }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita código vazio", () => {
    const parsed = TANQUE_LIGANTE_FORM_SCHEMA.safeParse(baseValues({ codigo: "" }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita capacidade <= 0", () => {
    const parsed = TANQUE_LIGANTE_FORM_SCHEMA.safeParse(baseValues({ capacidade_m3: 0 }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita densidade <= 0 quando informada", () => {
    const parsed = TANQUE_LIGANTE_FORM_SCHEMA.safeParse(
      baseValues({ densidade_estoque_kgm3: -5 })
    );
    expect(parsed.success).toBe(false);
  });
});

describe("buildTanqueLiganteInsert", () => {
  it("mescla obra_id/usina_id (contexto da página) com os valores do form", () => {
    const payload = buildTanqueLiganteInsert(baseValues(), OBRA_ID, USINA_ID);
    expect(payload).toEqual({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      codigo: "TQ-01",
      capacidade_m3: 50,
      densidade_estoque_kgm3: null,
      observacao: null,
    });
  });

  it("repassa densidade/observação quando informados", () => {
    const payload = buildTanqueLiganteInsert(
      baseValues({ densidade_estoque_kgm3: 1020, observacao: "Tanque novo" }),
      OBRA_ID,
      USINA_ID
    );
    expect(payload.densidade_estoque_kgm3).toBe(1020);
    expect(payload.observacao).toBe("Tanque novo");
  });
});

describe("calcNivelPct", () => {
  it("calcula percentual quando nivel_m3 e capacidade_m3 estão presentes", () => {
    expect(calcNivelPct({ nivel_m3: 25, capacidade_m3: 50 })).toBe(50);
  });

  it("retorna null quando nivel_m3 é null (sem densidade configurada)", () => {
    expect(calcNivelPct({ nivel_m3: null, capacidade_m3: 50 })).toBeNull();
  });

  it("clampa em 100 quando o saldo excede a capacidade (medição inconsistente não deve quebrar a UI)", () => {
    expect(calcNivelPct({ nivel_m3: 80, capacidade_m3: 50 })).toBe(100);
  });

  it("clampa em 0 quando nivel_m3 é negativo (saldo negativo por ajuste)", () => {
    expect(calcNivelPct({ nivel_m3: -5, capacidade_m3: 50 })).toBe(0);
  });
});
