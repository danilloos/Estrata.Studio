import { describe, it, expect } from "vitest";
import type { z } from "@/lib/zod";
import {
  TANQUE_LIGANTE_FORM_SCHEMA,
  buildTanqueLiganteInsert,
  nivelPct,
  type TanqueLiganteFormValues,
} from "../schema";

const OBRA_ID = "11111111-1111-1111-1111-111111111111";
const USINA_ID = "22222222-2222-2222-2222-222222222222";
const LIGANTE_ID = "33333333-3333-3333-3333-333333333333";

type Entrada = z.input<typeof TANQUE_LIGANTE_FORM_SCHEMA>;

function baseValues(overrides: Partial<Entrada> = {}): Entrada {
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
      baseValues({ densidade_estoque_kgm3: "1.020", observacao: "Tanque novo" })
    );
    expect(parsed.data?.densidade_estoque_kgm3).toBe(1020);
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

  it("rejeita densidade fora da faixa quando informada", () => {
    for (const ruim of ["-5", "899", "1101", "abc"]) expect(TANQUE_LIGANTE_FORM_SCHEMA.safeParse(baseValues({ densidade_estoque_kgm3: ruim })).success, ruim).toBe(false);
  });
});

const lidos = (overrides: Partial<Entrada> = {}): TanqueLiganteFormValues => TANQUE_LIGANTE_FORM_SCHEMA.parse(baseValues(overrides));

describe("buildTanqueLiganteInsert", () => {
  it("mescla obra_id/usina_id (contexto da página) com os valores do form", () => {
    const payload = buildTanqueLiganteInsert(lidos(), OBRA_ID, USINA_ID);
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
      lidos({ densidade_estoque_kgm3: "1020", observacao: "Tanque novo" }),
      OBRA_ID,
      USINA_ID
    );
    expect(payload.densidade_estoque_kgm3).toBe(1020);
    expect(payload.observacao).toBe("Tanque novo");
  });
});

describe("nivelPct", () => {
  it("volume medido sobre a capacidade, entre 0 e 100", () => {
    expect(nivelPct(25, 50)).toBe(50);
    expect(nivelPct(80, 50)).toBe(100);
  });
  it("capacidade zero não divide", () => expect(nivelPct(25, 0)).toBeNull());
});
