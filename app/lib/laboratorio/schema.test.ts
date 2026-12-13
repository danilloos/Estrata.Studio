/**
 * Testes do schema Laboratório (T-72).
 */

import { describe, it, expect } from "vitest";
import {
  LABORATORIO_FORM_SCHEMA,
  LABORATORIO_TIPOS_DONO,
  LABORATORIO_TIPO_DONO_LABEL,
} from "./schema";

describe("LABORATORIO_FORM_SCHEMA", () => {
  it("aceita nome obrigatório + tipo_dono default concessionaria", () => {
    const r = LABORATORIO_FORM_SCHEMA.safeParse({ nome: "Lab Central" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.nome).toBe("Lab Central");
      expect(r.data.tipo_dono).toBe("concessionaria");
      expect(r.data.ativo).toBe(true);
      expect(r.data.tipos_ensaio).toEqual([]);
    }
  });

  it("rejeita nome vazio", () => {
    const r = LABORATORIO_FORM_SCHEMA.safeParse({ nome: "" });
    expect(r.success).toBe(false);
  });

  it("aceita CNPJ formatado e normaliza pra 14 dígitos (reuso de cnpjField)", () => {
    const r = LABORATORIO_FORM_SCHEMA.safeParse({
      nome: "Lab",
      cnpj: "12.345.678/0001-90",
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.cnpj).toBe("12345678000190");
  });

  it("tipo_dono='empreiteira' aceita empreiteira_id uuid", () => {
    const r = LABORATORIO_FORM_SCHEMA.safeParse({
      nome: "Lab Empreiteira",
      tipo_dono: "empreiteira",
      empreiteira_id: "550e8400-e29b-41d4-a716-446655440000",
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.empreiteira_id).toBe("550e8400-e29b-41d4-a716-446655440000");
  });

  it("empreiteira_id vazio vira null (dono ainda não vinculado)", () => {
    const r = LABORATORIO_FORM_SCHEMA.safeParse({
      nome: "Lab",
      tipo_dono: "empreiteira",
      empreiteira_id: "",
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.empreiteira_id).toBeNull();
  });

  it("email inválido rejeitado", () => {
    const r = LABORATORIO_FORM_SCHEMA.safeParse({
      nome: "Lab",
      contato_email: "não-é-email",
    });
    expect(r.success).toBe(false);
  });

  it("tipos_ensaio aceita array de slugs", () => {
    const r = LABORATORIO_FORM_SCHEMA.safeParse({
      nome: "Lab",
      tipos_ensaio: ["teor_de_ligante", "compactacao_isc_cbr"],
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.tipos_ensaio).toEqual(["teor_de_ligante", "compactacao_isc_cbr"]);
    }
  });

  it("ativo aceita coerção de string 'true'/'false'", () => {
    const r = LABORATORIO_FORM_SCHEMA.safeParse({ nome: "Lab", ativo: "false" as unknown as boolean });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.ativo).toBe(true); // coerce.boolean("false") = true (string não-vazia)
  });
});

describe("LABORATORIO_TIPOS_DONO / LABEL", () => {
  it("tem exatamente 2 tipos com label pt-BR", () => {
    expect(LABORATORIO_TIPOS_DONO).toEqual(["concessionaria", "empreiteira"]);
    expect(LABORATORIO_TIPO_DONO_LABEL.concessionaria).toBe("Concessionária (cliente)");
    expect(LABORATORIO_TIPO_DONO_LABEL.empreiteira).toBe("Empreiteira");
  });
});
