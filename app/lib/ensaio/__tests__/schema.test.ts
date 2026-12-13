import { describe, it, expect } from "vitest";
import {
  ENSAIO_FORM_SCHEMA,
  ENSAIO_RESULTADO_SCHEMA,
  buildInsertPayload,
  toBadgeStatus,
  type EnsaioFormValues,
} from "../schema";

/**
 * Testes do schema zod do Ensaio (T-22 foundation).
 * Cobre: campos obrigatórios, tipos, validações (enum, UUID, ISO datetime),
 * opcionais aceitando "" / undefined, helpers (buildInsertPayload,
 * toBadgeStatus) e o schema do jsonb resultado.
 */

const LOTE_ID = "550e8400-e29b-41d4-a716-446655440000";
const PROJETO_DOSAGEM_ID = "11111111-1111-1111-1111-111111111111";

const valid: EnsaioFormValues = {
  familia: "misturas_asfalticas",
  etapa: "usinagem",
  ref_tipo: "lote",
  ref_id: LOTE_ID,
  ref_label: "Lote 2026-001",
  tipo: "teor_de_ligante",
  norma: "DNIT 041-ME",
  resultado_valor: 5.2,
  resultado_unidade: "%",
  parecer: "aprovado",
  responsavel: "Eng. Silva",
  laboratorio: "Lab Central",
  data: "2026-07-29T10:30",
};

describe("ENSAIO_FORM_SCHEMA", () => {
  it("aceita payload completo válido", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse(valid);
    expect(r.success).toBe(true);
  });

  it("aceita payload mínimo com só obrigatórios", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({
      familia: "ligantes",
      etapa: "laboratorio",
      ref_tipo: "rodovia_km",
      tipo: "penetracao",
      resultado_valor: 65,
      data: "2026-07-29",
    });
    expect(r.success).toBe(true);
  });

  // -------- Familia --------

  it("rejeita familia vazia", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, familia: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita familia fora do domínio", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, familia: "asfalto" });
    expect(r.success).toBe(false);
  });

  // -------- Etapa --------

  it("rejeita etapa fora do enum", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, etapa: "campo" });
    expect(r.success).toBe(false);
  });

  // -------- ref_tipo / ref_id --------

  it("rejeita ref_tipo fora do enum", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, ref_tipo: "nota_fiscal" });
    expect(r.success).toBe(false);
  });

  it("T-193: aceita ref_tipo=sondagem_camada com ref_id uuid", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      ref_tipo: "sondagem_camada",
      ref_id: "11111111-1111-4111-8111-111111111111",
      ref_label: "SP-001 · 1,00–2,45 m",
    });
    expect(r.success).toBe(true);
  });

  it("rejeita ref_id com formato não-UUID", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, ref_id: "não-uuid" });
    expect(r.success).toBe(false);
  });

  it("aceita ref_id vazio (transforma em undefined)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, ref_id: "" });
    expect(r.success).toBe(true);
  });

  it("aceita ref_label opcional vazio", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, ref_label: "" });
    expect(r.success).toBe(true);
  });

  it("rejeita ref_label muito longo (>200)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      ref_label: "x".repeat(201),
    });
    expect(r.success).toBe(false);
  });

  // -------- Tipo / Norma --------

  it("rejeita tipo vazio", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, tipo: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita tipo muito longo (>100)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, tipo: "x".repeat(101) });
    expect(r.success).toBe(false);
  });

  it("aceita norma vazia (opcional)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, norma: "" });
    expect(r.success).toBe(true);
  });

  // -------- Resultado --------

  it("aceita resultado_valor como number", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, resultado_valor: 5.2 });
    expect(r.success).toBe(true);
  });

  it("aceita resultado_valor como string (categórico)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      resultado_valor: "conforme",
    });
    expect(r.success).toBe(true);
  });

  it("rejeita resultado_valor string vazia", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, resultado_valor: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita resultado_valor como objeto", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      resultado_valor: { x: 1 } as unknown,
    });
    expect(r.success).toBe(false);
  });

  // -------- Parecer --------

  it("aceita parecer vazio (opcional)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, parecer: "" });
    expect(r.success).toBe(true);
  });

  it("rejeita parecer fora do enum", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, parecer: "conforme" });
    expect(r.success).toBe(false);
  });

  it("aceita os 4 pareceres canônicos", () => {
    for (const p of ["aprovado", "reprovado", "em_curso", "repetir"]) {
      const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, parecer: p });
      expect(r.success).toBe(true);
    }
  });

  // -------- Data --------

  it("aceita data no formato date-only (AAAA-MM-DD)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, data: "2026-07-29" });
    expect(r.success).toBe(true);
  });

  it("rejeita data vazia", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, data: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita data em formato brasileiro (dd/mm/aaaa)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({ ...valid, data: "29/07/2026" });
    expect(r.success).toBe(false);
  });

  it("rejeita data com mês inválido (13)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      data: "2026-13-01T10:00",
    });
    expect(r.success).toBe(false);
  });

  // -------- Strings opcionais --------

  it("rejeita responsavel muito longo (>200)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      responsavel: "x".repeat(201),
    });
    expect(r.success).toBe(false);
  });

  it("rejeita laboratorio muito longo (>200)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      laboratorio: "x".repeat(201),
    });
    expect(r.success).toBe(false);
  });

  it("rejeita resultado_unidade muito longo (>20)", () => {
    const r = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      resultado_unidade: "x".repeat(21),
    });
    expect(r.success).toBe(false);
  });
});

describe("ENSAIO_RESULTADO_SCHEMA (jsonb)", () => {
  it("aceita valor numérico + unidade", () => {
    const r = ENSAIO_RESULTADO_SCHEMA.safeParse({
      valor: 5.2,
      unidade: "%",
    });
    expect(r.success).toBe(true);
  });

  it("aceita valor string sem unidade", () => {
    const r = ENSAIO_RESULTADO_SCHEMA.safeParse({ valor: "conforme" });
    expect(r.success).toBe(true);
  });

  it("aceita metadata arbitrário", () => {
    const r = ENSAIO_RESULTADO_SCHEMA.safeParse({
      valor: 1500,
      unidade: "N",
      metadata: { corpo_de_prova: "CP-01", cura: "7d" },
    });
    expect(r.success).toBe(true);
  });

  it("rejeita sem valor", () => {
    const r = ENSAIO_RESULTADO_SCHEMA.safeParse({ unidade: "%" });
    expect(r.success).toBe(false);
  });

  it("rejeita valor booleano", () => {
    const r = ENSAIO_RESULTADO_SCHEMA.safeParse({ valor: true });
    expect(r.success).toBe(false);
  });

  it("rejeita valor null", () => {
    const r = ENSAIO_RESULTADO_SCHEMA.safeParse({ valor: null });
    expect(r.success).toBe(false);
  });
});

describe("buildInsertPayload", () => {
  const OBRA_ID = "22222222-2222-2222-2222-222222222222";

  it("constrói payload a partir do form com ref_id (lote)", () => {
    const parsed = ENSAIO_FORM_SCHEMA.safeParse(valid);
    if (!parsed.success) {
      throw new Error("form deveria ter validado");
    }
    const payload = buildInsertPayload(parsed.data, OBRA_ID);

    expect(payload.obra_id).toBe(OBRA_ID);
    expect(payload.familia).toBe("misturas_asfalticas");
    expect(payload.etapa).toBe("usinagem");
    expect(payload.ref_tipo).toBe("lote");
    expect(payload.ref_id).toBe(LOTE_ID);
    expect(payload.ref_label).toBe("Lote 2026-001");
    expect(payload.tipo).toBe("teor_de_ligante");
    expect(payload.norma).toBe("DNIT 041-ME");
    expect(payload.resultado).toEqual({ valor: 5.2, unidade: "%" });
    expect(payload.parecer).toBe("aprovado");
    expect(payload.responsavel).toBe("Eng. Silva");
    expect(payload.laboratorio).toBe("Lab Central");
    expect(payload.data).toBe("2026-07-29T10:30");
  });

  it("zera ref_id quando ref_tipo=rodovia_km (mesmo se vier preenchido)", () => {
    const parsed = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      ref_tipo: "rodovia_km",
      ref_id: LOTE_ID, // será ignorado
      ref_label: "BR-116 km 423+500",
    });
    if (!parsed.success) throw new Error("form deveria ter validado");
    const payload = buildInsertPayload(parsed.data, OBRA_ID);

    expect(payload.ref_id).toBeNull();
    expect(payload.ref_label).toBe("BR-116 km 423+500");
  });

  it("omite unidade do resultado quando form vem vazia", () => {
    const parsed = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      resultado_unidade: "",
    });
    if (!parsed.success) throw new Error("form deveria ter validado");
    const payload = buildInsertPayload(parsed.data, OBRA_ID);

    expect(payload.resultado).toEqual({ valor: 5.2 });
    expect("unidade" in payload.resultado).toBe(false);
  });

  it("normaliza campos opcionais vazios para null", () => {
    const parsed = ENSAIO_FORM_SCHEMA.safeParse({
      ...valid,
      ref_label: "",
      norma: "",
      parecer: "",
      responsavel: "",
      laboratorio: "",
    });
    if (!parsed.success) throw new Error("form deveria ter validado");
    const payload = buildInsertPayload(parsed.data, OBRA_ID);

    expect(payload.ref_label).toBeNull();
    expect(payload.norma).toBeNull();
    expect(payload.parecer).toBeNull();
    expect(payload.responsavel).toBeNull();
    expect(payload.laboratorio).toBeNull();
  });
});

describe("toBadgeStatus", () => {
  it("mapeia aprovado → aprovado (success)", () => {
    expect(toBadgeStatus("aprovado")).toBe("aprovado");
  });

  it("mapeia reprovado → reprovado (danger)", () => {
    expect(toBadgeStatus("reprovado")).toBe("reprovado");
  });

  it("mapeia em_curso → em-execucao (attention)", () => {
    expect(toBadgeStatus("em_curso")).toBe("em-execucao");
  });

  it("mapeia repetir → rascunho (neutral — StatusBadge sem 'repetir')", () => {
    expect(toBadgeStatus("repetir")).toBe("rascunho");
  });

  it("mapeia null → rascunho (sem parecer)", () => {
    expect(toBadgeStatus(null)).toBe("rascunho");
  });
});

// Re-exporta para garantir que os tipos compila fora do módulo.
describe("tipos exportados", () => {
  it("EnsaioFormValues aceita o payload válido", () => {
    const v: EnsaioFormValues = valid;
    expect(v.tipo).toBe("teor_de_ligante");
  });
});
