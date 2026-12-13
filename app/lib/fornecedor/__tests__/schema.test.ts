/**
 * Testes do schema Fornecedor (T-BrasilAPI).
 *
 * Valida o parsing zod, especialmente o campo CNPJ (com/sem formatação,
 * inválido, vazio). Os campos enriquecidos são todos opcionais.
 */

import { describe, it, expect } from "vitest";
import { FORNECEDOR_FORM_SCHEMA } from "../schema";

describe("FORNECEDOR_FORM_SCHEMA", () => {
  it("aceita nome obrigatório + CNPJ formatado", () => {
    const r = FORNECEDOR_FORM_SCHEMA.safeParse({
      nome: "Fornecedor ABC",
      cnpj: "12.345.678/0001-90",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.nome).toBe("Fornecedor ABC");
      expect(r.data.cnpj).toBe("12345678000190"); // normalizado para 14 dígitos
    }
  });

  it("aceita CNPJ sem formatação", () => {
    const r = FORNECEDOR_FORM_SCHEMA.safeParse({
      nome: "Teste",
      cnpj: "12345678000190",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.cnpj).toBe("12345678000190");
    }
  });

  it("aceita CNPJ vazio/null (opcional)", () => {
    const r = FORNECEDOR_FORM_SCHEMA.safeParse({
      nome: "Sem CNPJ",
      cnpj: "",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.cnpj).toBeNull();
    }
  });

  it("rejeita CNPJ com menos de 14 dígitos", () => {
    const r = FORNECEDOR_FORM_SCHEMA.safeParse({
      nome: "Teste",
      cnpj: "123456",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita nome vazio", () => {
    const r = FORNECEDOR_FORM_SCHEMA.safeParse({
      nome: "",
      cnpj: "12345678000190",
    });
    expect(r.success).toBe(false);
  });

  it("aceita campos enriquecidos opcionais", () => {
    const r = FORNECEDOR_FORM_SCHEMA.safeParse({
      nome: "Completo",
      cnpj: "12345678000190",
      razao_social: "Empresa Completa LTDA",
      nome_fantasia: "Completo",
      situacao_cadastral: "ATIVA",
      cnae_descricao: "Construção de rodovias",
      municipio: "São Paulo",
      uf: "SP",
      cep: "01000-000",
      ativo: true,
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.razao_social).toBe("Empresa Completa LTDA");
      expect(r.data.situacao_cadastral).toBe("ATIVA");
      expect(r.data.municipio).toBe("São Paulo");
    }
  });

  it("ativo default true quando omitido", () => {
    const r = FORNECEDOR_FORM_SCHEMA.safeParse({
      nome: "Default",
      cnpj: "12345678000190",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.ativo).toBe(true);
    }
  });

  it("ativo pode ser false", () => {
    const r = FORNECEDOR_FORM_SCHEMA.safeParse({
      nome: "Inativo",
      cnpj: "12345678000190",
      ativo: false,
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.ativo).toBe(false);
    }
  });
});
