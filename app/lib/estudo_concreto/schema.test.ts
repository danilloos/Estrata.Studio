import { describe, it, expect } from "vitest";
import { ESTUDO_CONCRETO_FORM_SCHEMA } from "./schema";

describe("ESTUDO_CONCRETO_FORM_SCHEMA", () => {
  it("aceita numero obrigatório, resto opcional", () => {
    const r = ESTUDO_CONCRETO_FORM_SCHEMA.safeParse({ numero: "TC-001" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.fck_alvo_mpa).toBeNull();
      expect(r.data.ativo).toBe(true);
    }
  });

  it("rejeita numero vazio", () => {
    const r = ESTUDO_CONCRETO_FORM_SCHEMA.safeParse({ numero: "" });
    expect(r.success).toBe(false);
  });

  it("converte fck/fctm string pt-BR pra number", () => {
    const r = ESTUDO_CONCRETO_FORM_SCHEMA.safeParse({
      numero: "TC-001",
      fck_alvo_mpa: "30,5",
      fctm_alvo_mpa: "4,2",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.fck_alvo_mpa).toBe(30.5);
      expect(r.data.fctm_alvo_mpa).toBe(4.2);
    }
  });

  it("relacao_agua_cimento_alvo não-numérico é rejeitado", () => {
    const r = ESTUDO_CONCRETO_FORM_SCHEMA.safeParse({
      numero: "TC-001",
      relacao_agua_cimento_alvo: "meio",
    });
    expect(r.success).toBe(false);
  });
});
