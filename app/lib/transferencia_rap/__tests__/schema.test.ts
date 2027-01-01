import { describe, it, expect } from "vitest";
import {
  TRANSFERENCIA_RAP_FORM_SCHEMA,
  buildTransferenciaRapInsert,
  type TransferenciaRapFormValues,
} from "../schema";

const OBRA_ID = "obra-1";
const PILHA_ID = "11111111-1111-1111-1111-111111111111";
const USINA_ID = "22222222-2222-2222-2222-222222222222";

function baseValues(overrides: Partial<TransferenciaRapFormValues> = {}): TransferenciaRapFormValues {
  return {
    pilha_origem_id: PILHA_ID,
    usina_destino_id: USINA_ID,
    data: "2026-08-30",
    hora: "10:00",
    medida: "volume_solto",
    quantidade: 12,
    placa_caminhao: "ABC1234",
    observacao: undefined,
    ...overrides,
  };
}

describe("TRANSFERENCIA_RAP_FORM_SCHEMA", () => {
  it("aceita payload válido", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues()).success).toBe(true);
  });

  it("aceita placa formato Mercosul", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ placa_caminhao: "ABC1D23" })).success).toBe(true);
  });

  it("rejeita placa em formato inválido", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ placa_caminhao: "12345" })).success).toBe(false);
  });

  it("aceita placa digitada com hífen e grava normalizada (abc-1234)", () => {
    const parsed = TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ placa_caminhao: "abc-1234" }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.placa_caminhao).toBe("ABC1234");
  });

  it("normaliza placa minúscula pra maiúscula", () => {
    const parsed = TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ placa_caminhao: "abc1234" }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.placa_caminhao).toBe("ABC1234");
  });

  it("rejeita quantidade <= 0", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ quantidade: 0 })).success).toBe(false);
  });

  it("rejeita pilha_origem_id fora do formato UUID", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ pilha_origem_id: "nao-uuid" })).success).toBe(false);
  });

  it("rejeita usina_destino_id fora do formato UUID", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ usina_destino_id: "nao-uuid" })).success).toBe(false);
  });

  it("rejeita data fora do formato ISO", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ data: "30/08/2026" })).success).toBe(false);
  });

  it("rejeita hora fora do formato HH:MM", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ hora: "10h00" })).success).toBe(false);
  });

  it("rejeita observacao > 2000 chars", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(baseValues({ observacao: "x".repeat(2001) })).success).toBe(false);
  });
});

describe("buildTransferenciaRapInsert", () => {
  it("monta payload com obra_id injetado", () => {
    const payload = buildTransferenciaRapInsert(baseValues(), OBRA_ID);
    expect(payload).toEqual({
      pilha_origem_id: PILHA_ID,
      usina_destino_id: USINA_ID,
      data: "2026-08-30",
      hora: "10:00",
      medida: "volume_solto",
      massa_t: null,
      volume_m3: 12,
      placa_caminhao: "ABC1234",
      observacao: null,
      obra_id: OBRA_ID,
    });
  });

  it("volume cortado não existe na transferência: o fresado já saiu da pista", () => {
    expect(TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse({ ...baseValues(), medida: "volume_cortado" }).success).toBe(false);
  });

  it("propaga observacao quando presente", () => {
    const payload = buildTransferenciaRapInsert(baseValues({ observacao: "teste" }), OBRA_ID);
    expect(payload.observacao).toBe("teste");
  });
});
