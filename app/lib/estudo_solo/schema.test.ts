import { describe, it, expect } from "vitest";
import { ESTUDO_SOLO_FORM_SCHEMA, ESTUDO_SOLO_TIPOS_FONTE } from "./schema";

describe("ESTUDO_SOLO_FORM_SCHEMA", () => {
  it("aceita campos obrigatórios mínimos", () => {
    const r = ESTUDO_SOLO_FORM_SCHEMA.safeParse({
      numero: "ES-001",
      tipo_fonte: "jazida",
      nome_fonte: "Jazida Km 42",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.ativo).toBe(true);
      expect(r.data.isc_alvo).toBeNull();
    }
  });

  it("rejeita numero vazio", () => {
    const r = ESTUDO_SOLO_FORM_SCHEMA.safeParse({
      numero: "",
      tipo_fonte: "jazida",
      nome_fonte: "X",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita tipo_fonte fora do enum", () => {
    const r = ESTUDO_SOLO_FORM_SCHEMA.safeParse({
      numero: "ES-001",
      tipo_fonte: "mina",
      nome_fonte: "X",
    });
    expect(r.success).toBe(false);
  });

  it("converte isc_alvo string pt-BR (vírgula) pra number", () => {
    const r = ESTUDO_SOLO_FORM_SCHEMA.safeParse({
      numero: "ES-001",
      tipo_fonte: "pedreira",
      nome_fonte: "X",
      isc_alvo: "12,5",
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.isc_alvo).toBe(12.5);
  });

  it("isc_alvo não-numérico é rejeitado", () => {
    const r = ESTUDO_SOLO_FORM_SCHEMA.safeParse({
      numero: "ES-001",
      tipo_fonte: "jazida",
      nome_fonte: "X",
      isc_alvo: "abc",
    });
    expect(r.success).toBe(false);
  });

  it("3 tipos de fonte cobertos", () => {
    expect(ESTUDO_SOLO_TIPOS_FONTE).toEqual(["jazida", "pedreira", "emprestimo"]);
  });
});
