import { describe, it, expect } from "vitest";
import { planoControleFormSchema } from "../schema";

describe("planoControleFormSchema", () => {
  const base = {
    obra_id: null as string | null,
    fe_code: "FE17",
    quantidade_fixa: null as number | null,
    frequencia_valor: null as number | null,
    frequencia_unidade: null as "m2" | "m3" | "t" | "dia" | null,
    contrato_ref: "",
  };

  it("aceita regra de quantidade fixa", () => {
    const result = planoControleFormSchema.safeParse({ ...base, quantidade_fixa: 32 });
    expect(result.success).toBe(true);
  });

  it("aceita regra de frequência (valor + unidade)", () => {
    const result = planoControleFormSchema.safeParse({
      ...base,
      frequencia_valor: 5000,
      frequencia_unidade: "m2",
    });
    expect(result.success).toBe(true);
  });

  it("rejeita quando nenhuma regra é informada", () => {
    const result = planoControleFormSchema.safeParse(base);
    expect(result.success).toBe(false);
  });

  it("rejeita frequência com valor sem unidade", () => {
    const result = planoControleFormSchema.safeParse({ ...base, frequencia_valor: 5000 });
    expect(result.success).toBe(false);
  });

  it("rejeita frequência com unidade sem valor", () => {
    const result = planoControleFormSchema.safeParse({ ...base, frequencia_unidade: "t" });
    expect(result.success).toBe(false);
  });

  it("aceita obra_id preenchido (override de obra)", () => {
    const result = planoControleFormSchema.safeParse({
      ...base,
      obra_id: "11111111-1111-1111-1111-111111111111",
      quantidade_fixa: 10,
    });
    expect(result.success).toBe(true);
  });

  it("string vazia em contrato_ref vira null", () => {
    const result = planoControleFormSchema.safeParse({ ...base, quantidade_fixa: 1 });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.contrato_ref).toBeNull();
  });

  it("rejeita quantidade_fixa não positiva", () => {
    const result = planoControleFormSchema.safeParse({ ...base, quantidade_fixa: 0 });
    expect(result.success).toBe(false);
  });
});
