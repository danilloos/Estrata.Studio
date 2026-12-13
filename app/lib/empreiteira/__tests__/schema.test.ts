import { describe, it, expect } from "vitest";
import { EMPREITEIRA_FORM_SCHEMA, cnpjField } from "../schema";

describe("cnpjField", () => {
  it("vazio ou ausente vira null", () => {
    expect(cnpjField.parse("")).toBeNull();
    expect(cnpjField.parse(undefined)).toBeNull();
  });

  it("remove a máscara e guarda 14 dígitos", () => {
    expect(cnpjField.parse("11.222.333/0001-81")).toBe("11222333000181");
  });

  it("rejeita CNPJ com quantidade errada de dígitos", () => {
    expect(cnpjField.safeParse("123").success).toBe(false);
  });
});

describe("EMPREITEIRA_FORM_SCHEMA", () => {
  it("exige o nome", () => {
    expect(EMPREITEIRA_FORM_SCHEMA.safeParse({ nome: "   " }).success).toBe(false);
  });

  it("aceita só o nome e deixa o resto vazio", () => {
    const r = EMPREITEIRA_FORM_SCHEMA.safeParse({ nome: " Pavimentos SA " });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.nome).toBe("Pavimentos SA");
      expect(r.data.cnpj).toBeNull();
      expect(r.data.municipio).toBeUndefined();
    }
  });

  it("campo opcional em branco vira undefined, não string vazia", () => {
    const r = EMPREITEIRA_FORM_SCHEMA.safeParse({ nome: "X", municipio: "  ", uf: "" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.municipio).toBeUndefined();
      expect(r.data.uf).toBeUndefined();
    }
  });

  it("rejeita e-mail de contato inválido e aceita vazio", () => {
    expect(EMPREITEIRA_FORM_SCHEMA.safeParse({ nome: "X", contato_email: "nao-e-email" }).success).toBe(false);
    expect(EMPREITEIRA_FORM_SCHEMA.safeParse({ nome: "X", contato_email: "" }).success).toBe(true);
    expect(EMPREITEIRA_FORM_SCHEMA.safeParse({ nome: "X", contato_email: "a@b.com" }).success).toBe(true);
  });

  it("respeita o limite de tamanho da UF", () => {
    expect(EMPREITEIRA_FORM_SCHEMA.safeParse({ nome: "X", uf: "SPX" }).success).toBe(false);
  });
});
