/**
 * Testes do schema zod do ensaio de campo (T-30).
 *
 * Cobertura:
 *   - ENSAIO_CAMPO_FORM_SCHEMA: validação master-detail (cabeçalho + CPs)
 *   - CORPO_PROVA_SCHEMA: campos obrigatórios/opcionais, densidades > 0
 *   - buildTrechoPayload + buildEnsaioCampoInsert + buildCorposProvaInsert:
 *     payloads corretos, gc_percent/conforme computados
 *   - refinements: km_final >= km_inicial, corpos_prova >= 1
 */

import { describe, it, expect } from "vitest";
import {
  ENSAIO_CAMPO_FORM_SCHEMA,
  CORPO_PROVA_SCHEMA,
  buildTrechoPayload,
  buildEnsaioCampoInsert,
  buildCorposProvaInsert,
  type EnsaioCampoFormValues,
} from "../schema";

// Factory de valores válidos para reduzir boilerplate nos testes.
function validValues(): EnsaioCampoFormValues {
  return {
    rodovia: "BR-116",
    km_inicial: 100,
    km_final: 200,
    sentido: "crescente",
    pista: "principal",
    faixa: "faixa_1",
    latitude: -23.5,
    longitude: -46.6,
    tipo_ensaio: "densidade_in_situ",
    data_ensaio: "2026-08-10",
    aplicacao_id: undefined,
    responsavel: undefined,
    laboratorio: undefined,
    observacao: undefined,
    corpos_prova: [
      {
        cp_numero: "CP-01",
        data_extracao: "2026-08-10",
        densidade_cp_extraido: 2.35,
        densidade_dosagem_laboratorio: 2.4,
        teor_aferido: undefined,
        observacao: undefined,
      },
    ],
  };
}

describe("ENSAIO_CAMPO_FORM_SCHEMA", () => {
  it("aceita valores válidos com 1 CP", () => {
    const parsed = ENSAIO_CAMPO_FORM_SCHEMA.safeParse(validValues());
    expect(parsed.success).toBe(true);
  });

  it("rejeita km_final < km_inicial", () => {
    const v = validValues();
    v.km_inicial = 200;
    v.km_final = 100;
    const parsed = ENSAIO_CAMPO_FORM_SCHEMA.safeParse(v);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const kmIssue = parsed.error.issues.find((i) =>
        i.path.includes("km_final")
      );
      expect(kmIssue).toBeDefined();
    }
  });

  it("rejeita array vazio de corpos_prova", () => {
    const v = validValues();
    v.corpos_prova = [];
    const parsed = ENSAIO_CAMPO_FORM_SCHEMA.safeParse(v);
    expect(parsed.success).toBe(false);
  });

  it("rejeita tipo_ensaio inválido", () => {
    const v = validValues();
    (v as unknown as { tipo_ensaio: string }).tipo_ensaio = "invalido";
    const parsed = ENSAIO_CAMPO_FORM_SCHEMA.safeParse(v);
    expect(parsed.success).toBe(false);
  });

  it("rejeita data_ensaio fora do formato ISO", () => {
    const v = validValues();
    v.data_ensaio = "10/08/2026";
    const parsed = ENSAIO_CAMPO_FORM_SCHEMA.safeParse(v);
    expect(parsed.success).toBe(false);
  });

  it("aceita múltiplos CPs", () => {
    const v = validValues();
    v.corpos_prova = [
      {
        cp_numero: "CP-01",
        data_extracao: "2026-08-10",
        densidade_cp_extraido: 2.35,
        densidade_dosagem_laboratorio: 2.4,
        teor_aferido: undefined,
        observacao: undefined,
      },
      {
        cp_numero: "CP-02",
        data_extracao: "2026-08-10",
        densidade_cp_extraido: 2.38,
        densidade_dosagem_laboratorio: 2.4,
        teor_aferido: undefined,
        observacao: undefined,
      },
    ];
    const parsed = ENSAIO_CAMPO_FORM_SCHEMA.safeParse(v);
    expect(parsed.success).toBe(true);
  });
});

describe("CORPO_PROVA_SCHEMA", () => {
  it("rejeita densidade_cp_extraido <= 0", () => {
    const parsed = CORPO_PROVA_SCHEMA.safeParse({
      cp_numero: "CP-01",
      data_extracao: "2026-08-10",
      densidade_cp_extraido: 0,
      densidade_dosagem_laboratorio: 2.4,
    });
    expect(parsed.success).toBe(false);
  });

  it("aceita CP sem densidades (ensaio de deflexão)", () => {
    const parsed = CORPO_PROVA_SCHEMA.safeParse({
      cp_numero: "CP-01",
      data_extracao: "2026-08-10",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejeita cp_numero vazio", () => {
    const parsed = CORPO_PROVA_SCHEMA.safeParse({
      cp_numero: "",
      data_extracao: "2026-08-10",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("buildTrechoPayload", () => {
  it("constrói payload com geom Point (lng antes de lat)", () => {
    const v = validValues();
    const payload = buildTrechoPayload(v, "obra-123");
    expect(payload.obra_id).toBe("obra-123");
    expect(payload.rodovia).toBe("BR-116");
    expect(payload.geom.type).toBe("Point");
    expect(payload.geom.coordinates).toEqual([-46.6, -23.5]);
  });
});

describe("buildEnsaioCampoInsert", () => {
  it("constrói payload com trecho_id e obra_id", () => {
    const v = validValues();
    const payload = buildEnsaioCampoInsert(v, "trecho-456", "obra-123");
    expect(payload.trecho_id).toBe("trecho-456");
    expect(payload.obra_id).toBe("obra-123");
    expect(payload.tipo_ensaio).toBe("densidade_in_situ");
    expect(payload.data_ensaio).toBe("2026-08-10");
  });
});

describe("buildCorposProvaInsert", () => {
  it("computa gc_percent e conforme=true quando GC >= 97", () => {
    const v = validValues();
    // 2.35 / 2.4 × 100 = 97.917 → conforme
    const payloads = buildCorposProvaInsert(v, "ensaio-789");
    expect(payloads).toHaveLength(1);
    expect(payloads[0].ensaio_campo_id).toBe("ensaio-789");
    expect(payloads[0].gc_percent).toBeCloseTo(97.917, 2);
    expect(payloads[0].conforme).toBe(true);
  });

  it("computa conforme=false quando GC < 97", () => {
    const v = validValues();
    v.corpos_prova[0].densidade_cp_extraido = 2.3;
    // 2.3 / 2.4 × 100 = 95.833 → reprovado
    const payloads = buildCorposProvaInsert(v, "ensaio-789");
    expect(payloads[0].gc_percent).toBeCloseTo(95.833, 2);
    expect(payloads[0].conforme).toBe(false);
  });

  it("computa conforme=null quando densidades ausentes", () => {
    const v = validValues();
    v.corpos_prova[0].densidade_cp_extraido = undefined;
    v.corpos_prova[0].densidade_dosagem_laboratorio = undefined;
    const payloads = buildCorposProvaInsert(v, "ensaio-789");
    expect(payloads[0].gc_percent).toBeNull();
    expect(payloads[0].conforme).toBeNull();
  });

  it("respeita meta customizada", () => {
    const v = validValues();
    // 2.35 / 2.4 × 100 = 97.917 → conforme se meta 97, reprovado se meta 98
    const payloadsMeta97 = buildCorposProvaInsert(v, "e1", 97);
    expect(payloadsMeta97[0].conforme).toBe(true);
    const payloadsMeta98 = buildCorposProvaInsert(v, "e1", 98);
    expect(payloadsMeta98[0].conforme).toBe(false);
  });
});
