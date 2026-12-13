import { describe, it, expect } from "vitest";
import {
  SEGMENTO_CADASTRO_SCHEMA,
  buildSegmentoInsert,
  isSegmentoTipoPista,
} from "../schema";

const OBRA_ID = "44444444-4444-4444-4444-444444444444";
const TRECHO_ID = "55555555-5555-5555-5555-555555555555";

const VALID_INPUT = {
  trecho_id: TRECHO_ID,
  ordem: 1,
  km_ref_inicial: "408+500",
  km_ref_final: "409+000",
  tipo_pista: "dupla",
  previsao_duplicacao: false,
  marginal_sul_existe: false,
  marginal_norte_existe: false,
  previsao_marginal_sul: false,
  previsao_marginal_norte: false,
};

describe("isSegmentoTipoPista", () => {
  it("aceita dupla/simples", () => {
    expect(isSegmentoTipoPista("dupla")).toBe(true);
    expect(isSegmentoTipoPista("simples")).toBe(true);
  });

  it("rejeita valores fora do enum", () => {
    expect(isSegmentoTipoPista("tripla")).toBe(false);
  });
});

describe("SEGMENTO_CADASTRO_SCHEMA", () => {
  it("aceita payload válido", () => {
    const result = SEGMENTO_CADASTRO_SCHEMA.safeParse(VALID_INPUT);
    expect(result.success).toBe(true);
  });

  it("rejeita trecho_id fora do padrão UUID", () => {
    const result = SEGMENTO_CADASTRO_SCHEMA.safeParse({ ...VALID_INPUT, trecho_id: "não-uuid" });
    expect(result.success).toBe(false);
  });

  it("rejeita ordem < 1", () => {
    const result = SEGMENTO_CADASTRO_SCHEMA.safeParse({ ...VALID_INPUT, ordem: 0 });
    expect(result.success).toBe(false);
  });

  it("rejeita km_ref_inicial vazio", () => {
    const result = SEGMENTO_CADASTRO_SCHEMA.safeParse({ ...VALID_INPUT, km_ref_inicial: "" });
    expect(result.success).toBe(false);
  });

  it("rejeita tipo_pista inválido", () => {
    const result = SEGMENTO_CADASTRO_SCHEMA.safeParse({ ...VALID_INPUT, tipo_pista: "tripla" });
    expect(result.success).toBe(false);
  });

  it("aplica default false quando os booleanos são omitidos", () => {
    const { previsao_duplicacao, marginal_sul_existe, marginal_norte_existe, previsao_marginal_sul, previsao_marginal_norte, ...rest } = VALID_INPUT;
    const result = SEGMENTO_CADASTRO_SCHEMA.safeParse(rest);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.previsao_duplicacao).toBe(false);
      expect(result.data.marginal_sul_existe).toBe(false);
    }
  });
});

describe("buildSegmentoInsert", () => {
  it("monta o payload com obra_id injetado", () => {
    const parsed = SEGMENTO_CADASTRO_SCHEMA.parse(VALID_INPUT);
    const payload = buildSegmentoInsert(parsed, OBRA_ID);
    expect(payload).toEqual({
      trecho_id: TRECHO_ID,
      ordem: 1,
      km_ref_inicial: "408+500",
      km_ref_final: "409+000",
      tipo_pista: "dupla",
      previsao_duplicacao: false,
      marginal_sul_existe: false,
      marginal_norte_existe: false,
      previsao_marginal_sul: false,
      previsao_marginal_norte: false,
      obra_id: OBRA_ID,
    });
  });
});
