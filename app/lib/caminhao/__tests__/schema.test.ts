import { describe, it, expect } from "vitest";
import { CAMINHAO_FORM_SCHEMA, MOTORISTA_SCHEMA } from "../schema";

const EMP = "11111111-1111-4111-8111-111111111111";
const base = {
  empreiteira_id: EMP, placa: "abc-1d23", capacidade_t: "20", capacidade_m3: "12,5",
  motorista_nome: " José da Silva ", motorista_whatsapp: "(71) 99999-8888",
};

describe("motorista no cadastro (DECISÃO-79)", () => {
  it("nome e WhatsApp obrigatórios; WhatsApp normalizado para E.164", () => {
    const r = CAMINHAO_FORM_SCHEMA.safeParse(base);
    expect(r.success && r.data.motorista_nome).toBe("José da Silva");
    expect(r.success && r.data.motorista_whatsapp).toBe("5571999998888");
    const sem = CAMINHAO_FORM_SCHEMA.safeParse({ ...base, motorista_nome: "", motorista_whatsapp: "123" });
    expect(sem.success ? [] : Object.keys(sem.error.flatten().fieldErrors)).toEqual(
      expect.arrayContaining(["motorista_nome", "motorista_whatsapp"])
    );
  });
  it("MOTORISTA_SCHEMA (troca) aplica a mesma regra", () => {
    expect(MOTORISTA_SCHEMA.safeParse({ motorista_nome: "Zé Ok", motorista_whatsapp: "71 3333-4444" }).success).toBe(true);
    expect(MOTORISTA_SCHEMA.safeParse({ motorista_nome: "Z", motorista_whatsapp: "71 3333-4444" }).success).toBe(false);
  });
});

describe("CAMINHAO_FORM_SCHEMA", () => {
  it("normaliza a placa e lê número pt-BR", () => {
    const r = CAMINHAO_FORM_SCHEMA.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.placa).toBe("ABC1D23");
      expect(r.data.capacidade_t).toBe(20);
      expect(r.data.capacidade_m3).toBe(12.5);
    }
  });
  it("recusa placa inválida, empreiteira vazia e capacidade fora de 0 < x ≤ limite", () => {
    const erro = (v: Record<string, unknown>) => {
      const r = CAMINHAO_FORM_SCHEMA.safeParse({ ...base, ...v });
      return r.success ? null : Object.keys(r.error.flatten().fieldErrors);
    };
    expect(erro({ placa: "AB12" })).toContain("placa");
    expect(erro({ empreiteira_id: "" })).toContain("empreiteira_id");
    expect(erro({ capacidade_t: "0" })).toContain("capacidade_t");
    expect(erro({ capacidade_t: "80,1" })).toContain("capacidade_t");
    expect(erro({ capacidade_m3: "" })).toContain("capacidade_m3");
    expect(erro({ capacidade_m3: "60,1" })).toContain("capacidade_m3");
    expect(CAMINHAO_FORM_SCHEMA.safeParse({ ...base, capacidade_t: "80", capacidade_m3: "60" }).success).toBe(true);
  });
  it("observação é opcional", () => {
    const r = CAMINHAO_FORM_SCHEMA.safeParse({ ...base, observacao: "  " });
    expect(r.success && r.data.observacao).toBeFalsy();
  });
});
