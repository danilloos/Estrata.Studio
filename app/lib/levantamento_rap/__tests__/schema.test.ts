import { describe, it, expect } from "vitest";
import {
  LEVANTAMENTO_FORM_SCHEMA,
  buildLevantamentoInsert,
  FORMA_LEVANTAMENTO_VALUES,
  FORMA_LEVANTAMENTO_OPTIONS,
} from "../schema";

/**
 * Testes do schema Zod do Levantamento de RAP (cubagem) — T-113.B.
 */

function buildValid(overrides: Record<string, unknown> = {}) {
  return {
    data: "2026-09-07",
    volume_m3: 850,
    forma_levantamento: "topografia",
    contaminacao: "limpo",
    observacao: undefined,
    ...overrides,
  };
}

describe("LEVANTAMENTO_FORM_SCHEMA", () => {
  it("aceita payload válido mínimo (limpo, sem observação)", () => {
    const result = LEVANTAMENTO_FORM_SCHEMA.safeParse(buildValid());
    expect(result.success).toBe(true);
  });

  it("rejeita data fora do formato ISO", () => {
    const result = LEVANTAMENTO_FORM_SCHEMA.safeParse(buildValid({ data: "07/09/2026" }));
    expect(result.success).toBe(false);
  });

  it("rejeita volume não positivo", () => {
    const result = LEVANTAMENTO_FORM_SCHEMA.safeParse(buildValid({ volume_m3: 0 }));
    expect(result.success).toBe(false);
  });

  it("rejeita forma_levantamento fora do enum", () => {
    const result = LEVANTAMENTO_FORM_SCHEMA.safeParse(
      buildValid({ forma_levantamento: "drone" })
    );
    expect(result.success).toBe(false);
  });

  it("rejeita contaminacao fora do enum", () => {
    const result = LEVANTAMENTO_FORM_SCHEMA.safeParse(buildValid({ contaminacao: "sim" }));
    expect(result.success).toBe(false);
  });

  it("contaminacao='organica' SEM observação é rejeitado (refine)", () => {
    const result = LEVANTAMENTO_FORM_SCHEMA.safeParse(
      buildValid({ contaminacao: "organica", observacao: undefined })
    );
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path[0] === "observacao");
      expect(issue?.message).toMatch(/Descreva a contaminação/);
    }
  });

  it("contaminacao='inorganica' COM observação passa", () => {
    const result = LEVANTAMENTO_FORM_SCHEMA.safeParse(
      buildValid({ contaminacao: "inorganica", observacao: "Resíduo de óleo visível na pilha." })
    );
    expect(result.success).toBe(true);
  });

  it("contaminacao='limpo' SEM observação passa (refine só exige quando contaminado)", () => {
    const result = LEVANTAMENTO_FORM_SCHEMA.safeParse(
      buildValid({ contaminacao: "limpo", observacao: undefined })
    );
    expect(result.success).toBe(true);
  });

  it("string vazia em observacao normaliza pra undefined (não conta como preenchida)", () => {
    const result = LEVANTAMENTO_FORM_SCHEMA.safeParse(
      buildValid({ contaminacao: "organica", observacao: "" })
    );
    expect(result.success).toBe(false);
  });
});

describe("FORMA_LEVANTAMENTO_OPTIONS", () => {
  it("expõe as 5 opções na ordem certa", () => {
    expect(FORMA_LEVANTAMENTO_VALUES).toEqual([
      "estimado",
      "topografia",
      "aerolevantamento_foto",
      "aerolevantamento_laser",
      "laser_mao",
    ]);
    expect(FORMA_LEVANTAMENTO_OPTIONS).toHaveLength(5);
    expect(FORMA_LEVANTAMENTO_OPTIONS[0]).toEqual({ value: "estimado", label: "Estimado" });
  });
});

describe("buildLevantamentoInsert", () => {
  it("monta o payload com pilha_id/obra_id do contexto + observacao null quando ausente", () => {
    const parsed = LEVANTAMENTO_FORM_SCHEMA.parse(buildValid());
    const payload = buildLevantamentoInsert(parsed, "pilha-1", "obra-1");
    expect(payload).toEqual({
      pilha_id: "pilha-1",
      obra_id: "obra-1",
      data: "2026-09-07",
      volume_m3: 850,
      densidade: null,
      forma_levantamento: "topografia",
      contaminacao: "limpo",
      observacao: null,
    });
  });

  it("observacao='' (valor padrão de FormData.get ausente) vira null no payload, não string vazia", () => {
    // Regressão: `.optional().or(z.literal(""))` sozinho não normaliza ""
    // (achado ao rodar criarLevantamentoAction com FormData real — o campo
    // ausente chega como "" via `String(formData.get(...) ?? "")`, não
    // undefined). Corrigido com z.preprocess.
    const parsed = LEVANTAMENTO_FORM_SCHEMA.parse(buildValid({ observacao: "" }));
    const payload = buildLevantamentoInsert(parsed, "pilha-1", "obra-1");
    expect(payload.observacao).toBeNull();
  });

  it("densidade medida vai para o banco; zero ou acima de 5 t/m³ é recusada", () => {
    expect(buildLevantamentoInsert(LEVANTAMENTO_FORM_SCHEMA.parse(buildValid({ densidade: 1.62 })), "pilha-1", "obra-1").densidade).toBe(1.62);
    expect(LEVANTAMENTO_FORM_SCHEMA.safeParse(buildValid({ densidade: 0 })).success).toBe(false);
    expect(LEVANTAMENTO_FORM_SCHEMA.safeParse(buildValid({ densidade: 1620 })).success).toBe(false);
  });

  it("preserva observacao quando presente", () => {
    const parsed = LEVANTAMENTO_FORM_SCHEMA.parse(
      buildValid({ contaminacao: "organica", observacao: "Óleo visível" })
    );
    const payload = buildLevantamentoInsert(parsed, "pilha-1", "obra-1");
    expect(payload.observacao).toBe("Óleo visível");
  });
});
