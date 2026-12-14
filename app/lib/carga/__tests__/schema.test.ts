import { describe, it, expect } from "vitest";
import { CANCELAR_SAIDA_SCHEMA, REGISTRAR_SAIDA_SCHEMA } from "../schema";

const U = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
const base = {
  lote_id: U(1), caminhao_id: U(2), obra_id: U(3), termometro_id: U(4),
  rodovia: " br-116 ", km: "412,3", sentido: "norte", faixa: "faixa_a",
  peso_t: "18,5", temperatura_c: "160", ticket_balanca: " TK-1 ",
};

describe("REGISTRAR_SAIDA_SCHEMA", () => {
  it("lê número pt-BR, apara texto e põe a rodovia em maiúsculas", () => {
    const r = REGISTRAR_SAIDA_SCHEMA.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.km).toBe(412.3);
      expect(r.data.peso_t).toBe(18.5);
      expect(r.data.temperatura_c).toBe(160);
      expect(r.data.rodovia).toBe("BR-116");
      expect(r.data.ticket_balanca).toBe("TK-1");
      expect(r.data.justificativa_peso).toBeUndefined();
    }
  });

  it("todos obrigatórios (L18); sentido e faixa da lista do trecho", () => {
    const r = REGISTRAR_SAIDA_SCHEMA.safeParse({
      ...base, caminhao_id: "", rodovia: "", km: "", peso_t: "0", temperatura_c: "", ticket_balanca: "",
      sentido: "subindo", faixa: "x",
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(Object.keys(r.error.flatten().fieldErrors).sort()).toEqual(
        ["caminhao_id", "faixa", "km", "peso_t", "rodovia", "sentido", "temperatura_c", "ticket_balanca"].sort()
      );
    }
  });
});

describe("P-08: frases por campo, com maiúscula e concordância", () => {
  const msgs = (over: Record<string, string>) => {
    const r = REGISTRAR_SAIDA_SCHEMA.safeParse({ ...base, ...over });
    return r.success ? {} : r.error.flatten().fieldErrors;
  };

  it("peso zero → 'Peso inválido.'", () => {
    expect(msgs({ peso_t: "0" }).peso_t).toEqual(["Peso inválido."]);
  });
  it("temperatura negativa → 'Temperatura inválida.'", () => {
    expect(msgs({ temperatura_c: "-5" }).temperatura_c).toEqual(["Temperatura inválida."]);
  });
  it("peso acima do limite → 'Peso acima do limite.'", () => {
    expect(msgs({ peso_t: "500" }).peso_t).toEqual(["Peso acima do limite."]);
  });
  it("km negativo → 'Km inválido.'", () => {
    expect(msgs({ km: "-1" }).km).toEqual(["Km inválido."]);
  });
});

describe("CANCELAR_SAIDA_SCHEMA", () => {
  it("motivo obrigatório", () => {
    expect(CANCELAR_SAIDA_SCHEMA.safeParse({ saida_id: U(1), motivo: "  " }).success).toBe(false);
    expect(CANCELAR_SAIDA_SCHEMA.safeParse({ saida_id: U(1), motivo: "erro de peso" }).success).toBe(true);
  });
});
