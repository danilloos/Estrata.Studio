import { describe, expect, it } from "vitest";
import { optionalString } from "../optional-string";

describe("optionalString", () => {
  const schema = optionalString(5, "Máximo 5 caracteres");

  it("string vazia vira undefined (não '')", () => {
    expect(schema.parse("")).toBeUndefined();
  });

  it("só espaços vira undefined", () => {
    expect(schema.parse("   ")).toBeUndefined();
  });

  it("ausente continua undefined", () => {
    expect(schema.parse(undefined)).toBeUndefined();
  });

  it("valor preenchido é aparado e preservado", () => {
    expect(schema.parse("  abc ")).toBe("abc");
  });

  it("rejeita acima do limite com a mensagem dada", () => {
    const r = schema.safeParse("abcdef");
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("Máximo 5 caracteres");
  });
});
