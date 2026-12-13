import { describe, it, expect } from "vitest";
import {
  AJUSTE_ESTOQUE_FORM_SCHEMA,
  buildAjusteEstoqueInsert,
  type AjusteEstoqueFormValues,
} from "../schema";

const OBRA_ID = "11111111-1111-1111-1111-111111111111";
const USINA_ID = "22222222-2222-2222-2222-222222222222";
const LIGANTE_ID = "33333333-3333-3333-3333-333333333333";

function baseValues(overrides: Partial<AjusteEstoqueFormValues> = {}): AjusteEstoqueFormValues {
  return {
    usina_id: USINA_ID,
    ligante_id: LIGANTE_ID,
    modo: "entrada",
    quantidade_t: 5,
    motivo: "Inventário físico do tanque 2",
    ...overrides,
  };
}

describe("AJUSTE_ESTOQUE_FORM_SCHEMA", () => {
  it("aceita payload válido", () => {
    expect(AJUSTE_ESTOQUE_FORM_SCHEMA.safeParse(baseValues()).success).toBe(true);
  });

  it("rejeita usina_id fora do formato UUID", () => {
    const parsed = AJUSTE_ESTOQUE_FORM_SCHEMA.safeParse(baseValues({ usina_id: "nao-uuid" }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita quantidade_t <= 0 (usuário sempre digita positivo, sinal vem do modo)", () => {
    const parsed = AJUSTE_ESTOQUE_FORM_SCHEMA.safeParse(baseValues({ quantidade_t: 0 }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita motivo vazio", () => {
    const parsed = AJUSTE_ESTOQUE_FORM_SCHEMA.safeParse(baseValues({ motivo: "" }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita modo fora do enum", () => {
    const parsed = AJUSTE_ESTOQUE_FORM_SCHEMA.safeParse({
      ...baseValues(),
      modo: "transferencia",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("buildAjusteEstoqueInsert", () => {
  it("modo entrada mantém quantidade positiva", () => {
    const payload = buildAjusteEstoqueInsert(baseValues({ modo: "entrada", quantidade_t: 5 }), OBRA_ID);
    expect(payload.quantidade_t).toBe(5);
  });

  it("modo saida converte pra negativo", () => {
    const payload = buildAjusteEstoqueInsert(baseValues({ modo: "saida", quantidade_t: 5 }), OBRA_ID);
    expect(payload.quantidade_t).toBe(-5);
  });

  it("inclui obra_id/usina_id/ligante_id/tanque_id/motivo no payload", () => {
    const payload = buildAjusteEstoqueInsert(baseValues(), OBRA_ID);
    expect(payload).toEqual({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      tanque_id: null,
      quantidade_t: 5,
      motivo: "Inventário físico do tanque 2",
    });
  });

  it("T-104: repassa tanque_id quando informado", () => {
    const TANQUE_ID = "44444444-4444-4444-4444-444444444444";
    const payload = buildAjusteEstoqueInsert(baseValues({ tanque_id: TANQUE_ID }), OBRA_ID);
    expect(payload.tanque_id).toBe(TANQUE_ID);
  });
});
