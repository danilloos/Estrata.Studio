import { describe, it, expect } from "vitest";
import { ANULACAO_SCHEMA, RESERVA_SCHEMA } from "../schema";

describe("RESERVA_SCHEMA", () => {
  it("aceita de 1 a 50, vindo como texto do formulário", () => {
    expect(RESERVA_SCHEMA.parse({ quantidade: "1" }).quantidade).toBe(1);
    expect(RESERVA_SCHEMA.parse({ quantidade: "50" }).quantidade).toBe(50);
  });
  it.each(["0", "51", "-2", "", "abc", "2,5", null])("recusa %j", (q) => {
    const r = RESERVA_SCHEMA.safeParse({ quantidade: q });
    expect(r.success).toBe(false);
  });
  it("a mensagem diz o limite", () => {
    const r = RESERVA_SCHEMA.safeParse({ quantidade: "51" });
    expect(r.success ? "" : r.error.issues[0].message).toMatch(/1 a 50/);
  });
});

describe("ANULACAO_SCHEMA", () => {
  const id = "00000000-0000-0000-0000-0000000000f1";
  it("exige reserva e motivo; apara espaços", () => {
    expect(ANULACAO_SCHEMA.parse({ reservaId: id, motivo: "  lote impresso com erro " }).motivo).toBe("lote impresso com erro");
  });
  it("recusa motivo vazio, só espaços ou com mais de 500 caracteres", () => {
    expect(ANULACAO_SCHEMA.safeParse({ reservaId: id, motivo: "   " }).success).toBe(false);
    expect(ANULACAO_SCHEMA.safeParse({ reservaId: id, motivo: "x".repeat(501) }).success).toBe(false);
    expect(ANULACAO_SCHEMA.safeParse({ reservaId: id, motivo: "x".repeat(500) }).success).toBe(true);
  });
  it("recusa reserva que não é identificador", () => {
    expect(ANULACAO_SCHEMA.safeParse({ reservaId: "abc", motivo: "ok" }).success).toBe(false);
  });
});
