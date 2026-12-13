import { describe, it, expect } from "vitest";
import { USINA_FORM_SCHEMA } from "../schema";

describe("USINA_FORM_SCHEMA.codigo", () => {
  it("normaliza para caixa alta", () => {
    const r = USINA_FORM_SCHEMA.safeParse({ nome: "U", codigo: " ab12 " });
    expect(r.success && r.data.codigo).toBe("AB12");
  });
  it("vazio vira indefinido", () => {
    const r = USINA_FORM_SCHEMA.safeParse({ nome: "U", codigo: "" });
    expect(r.success && r.data.codigo).toBeUndefined();
  });
  it("recusa menos de 3 e mais de 6", () => {
    expect(USINA_FORM_SCHEMA.safeParse({ nome: "U", codigo: "AB" }).success).toBe(false);
    expect(USINA_FORM_SCHEMA.safeParse({ nome: "U", codigo: "ABCDEFG" }).success).toBe(false);
  });
});
