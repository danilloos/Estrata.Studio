import { describe, it, expect } from "vitest";
import { CNPJ_ACEITO_SCHEMA } from "../schema";

describe("CNPJ_ACEITO_SCHEMA", () => {
  it("CNPJ com máscara vira 14 dígitos", () => {
    const r = CNPJ_ACEITO_SCHEMA.safeParse({ cnpj: "11.444.777/0001-61", razao_social: "Empresa Exemplo Ltda" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toEqual({ cnpj: "11444777000161", razao_social: "Empresa Exemplo Ltda" });
  });

  it("13 dígitos é recusado", () => {
    const r = CNPJ_ACEITO_SCHEMA.safeParse({ cnpj: "1144477700016", razao_social: "Empresa Exemplo Ltda" });
    expect(r.success).toBe(false);
  });

  it("CNPJ vazio é recusado com a frase do campo", () => {
    const r = CNPJ_ACEITO_SCHEMA.safeParse({ cnpj: "", razao_social: "Empresa Exemplo Ltda" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.map((i) => i.message)).toContain("Informe o CNPJ com 14 dígitos.");
  });

  it("razão social vazia ou acima de 300 caracteres é recusada", () => {
    expect(CNPJ_ACEITO_SCHEMA.safeParse({ cnpj: "11444777000161", razao_social: "  " }).success).toBe(false);
    const r = CNPJ_ACEITO_SCHEMA.safeParse({ cnpj: "11444777000161", razao_social: "" });
    if (!r.success) expect(r.error.issues.map((i) => i.message)).toContain("Informe a razão social.");
    expect(CNPJ_ACEITO_SCHEMA.safeParse({ cnpj: "11444777000161", razao_social: "x".repeat(301) }).success).toBe(false);
  });
});
