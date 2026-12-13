import { describe, it, expect } from "vitest";
import {
  NFE_FORM_SCHEMA,
  buildInsertPayload,
  NFE_FILTER_VALUES,
  isNfeFilterValue,
} from "../schema";

/**
 * Testes do schema zod da NF-e (T-11).
 * Cobre: campos obrigatórios, tipos, validações (UUID, datas, números),
 * opcionais aceitando "" / undefined, e helpers (buildInsertPayload,
 * filtros, typeguards).
 */
describe("NFE_FORM_SCHEMA", () => {
  const valid = {
    numero: "000.123.456",
    data_nf: "2026-07-14",
    ligante_id: "550e8400-e29b-41d4-a716-446655440000",
    quantidade_t: 19.2,
  };

  it("aceita payload mínimo válido (só obrigatórios)", () => {
    const r = NFE_FORM_SCHEMA.safeParse(valid);
    expect(r.success).toBe(true);
  });

  it("aceita payload completo com opcionais", () => {
    const r = NFE_FORM_SCHEMA.safeParse({
      ...valid,
      fornecedor_id: "11111111-1111-1111-1111-111111111111",
      local_entrega_id: "22222222-2222-2222-2222-222222222222",
      data_chegada: "2026-07-15",
      valor_unitario: 750.5,
      ensaios: "Laudo cap",
      observacao: "Confere com pedido",
    });
    expect(r.success).toBe(true);
  });

  it("rejeita número vazio", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, numero: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita número muito longo (>50)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, numero: "x".repeat(51) });
    expect(r.success).toBe(false);
  });

  it("rejeita data_nf em formato brasileiro (dd/mm/aaaa)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, data_nf: "14/07/2026" });
    expect(r.success).toBe(false);
  });

  it("rejeita data_nf inválida (mês 13)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, data_nf: "2026-13-01" });
    expect(r.success).toBe(false);
  });

  it("rejeita ligante_id não-UUID", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, ligante_id: "abc" });
    expect(r.success).toBe(false);
  });

  it("rejeita quantidade_t = 0", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, quantidade_t: 0 });
    expect(r.success).toBe(false);
  });

  it("rejeita quantidade_t negativa", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, quantidade_t: -5 });
    expect(r.success).toBe(false);
  });

  it("rejeita quantidade_t com string (deve vir number)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({
      ...valid,
      quantidade_t: "19.2" as unknown as number,
    });
    expect(r.success).toBe(false);
  });

  it("aceita valor_unitario undefined (opcional)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid });
    expect(r.success).toBe(true);
  });

  it("rejeita valor_unitario negativo mesmo sendo opcional", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, valor_unitario: -10 });
    expect(r.success).toBe(false);
  });

  it("trata string vazia em fornecedor_id como undefined", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, fornecedor_id: "" });
    expect(r.success).toBe(true);
  });

  it("trata string vazia em ensaios como undefined", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, ensaios: "" });
    expect(r.success).toBe(true);
  });

  it("rejeita ensaios > 2000 caracteres", () => {
    const r = NFE_FORM_SCHEMA.safeParse({
      ...valid,
      ensaios: "x".repeat(2001),
    });
    expect(r.success).toBe(false);
  });

  it("aceita data_chegada undefined", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid });
    expect(r.success).toBe(true);
  });

  it("rejeita data_chegada em formato brasileiro", () => {
    const r = NFE_FORM_SCHEMA.safeParse({
      ...valid,
      data_chegada: "14/07/2026",
    });
    expect(r.success).toBe(false);
  });
});

describe("buildInsertPayload", () => {
  it("constrói payload com status 'rascunho' e obra_id fornecido", () => {
    const values = {
      numero: "NF-1",
      data_nf: "2026-07-14",
      ligante_id: "550e8400-e29b-41d4-a716-446655440000",
      quantidade_t: 19.2,
      fornecedor_id: undefined,
      local_entrega_id: undefined,
      data_chegada: undefined,
      valor_unitario: undefined,
      ensaios: undefined,
      observacao: undefined,
    };
    const p = buildInsertPayload(values, "obra-123");
    expect(p.obra_id).toBe("obra-123");
    expect(p.status).toBe("rascunho");
    expect(p.fornecedor_id).toBeNull();
    expect(p.local_entrega_id).toBeNull();
    expect(p.data_chegada).toBeNull();
    expect(p.ensaios).toBeNull();
    expect(p.observacao).toBeNull();
  });

  it("preserva opcionais quando preenchidos", () => {
    const p = buildInsertPayload(
      {
        numero: "NF-2",
        data_nf: "2026-07-14",
        ligante_id: "550e8400-e29b-41d4-a716-446655440000",
        quantidade_t: 10,
        fornecedor_id: "11111111-1111-1111-1111-111111111111",
        local_entrega_id: "22222222-2222-2222-2222-222222222222",
        data_chegada: "2026-07-15",
        valor_unitario: 500.5,
        ensaios: "Laudo",
        observacao: "ok",
      },
      "proj-123"
    );
    expect(p.fornecedor_id).toBe("11111111-1111-1111-1111-111111111111");
    expect(p.valor_unitario).toBe(500.5);
    expect(p.ensaios).toBe("Laudo");
  });
});

describe("NfeFilterValue", () => {
  it("NFE_FILTER_VALUES contém 'todos' + 4 status canônicos", () => {
    expect(NFE_FILTER_VALUES).toEqual([
      "todos",
      "rascunho",
      "pendente",
      "valido",
      "bloqueado",
    ]);
  });

  it("isNfeFilterValue aceita 'todos' e status canônicos", () => {
    expect(isNfeFilterValue("todos")).toBe(true);
    expect(isNfeFilterValue("rascunho")).toBe(true);
    expect(isNfeFilterValue("valido")).toBe(true);
  });

  it("isNfeFilterValue rejeita status inválido", () => {
    expect(isNfeFilterValue("concluida")).toBe(false);
    expect(isNfeFilterValue("")).toBe(false);
  });
});
