import { describe, it, expect } from "vitest";
import { formatarTelefone, linkWhatsapp, normalizarWhatsapp, WHATSAPP_E164_REGEX } from "./telefone";

/** Mesmos casos do C396 (normalizar_whatsapp, migration 0138). */
describe("normalizarWhatsapp", () => {
  it("aceita celular e fixo com DDD, com ou sem 55, com máscara", () => {
    expect(normalizarWhatsapp("(71) 99999-8888")).toBe("5571999998888");
    expect(normalizarWhatsapp("+55 71 3333-4444")).toBe("557133334444");
    expect(normalizarWhatsapp("071 99999-8888")).toBe("5571999998888");
    expect(normalizarWhatsapp("5575999990004")).toBe("5575999990004");
  });

  it("recusa sem DDD, curto ou celular sem o 9", () => {
    expect(normalizarWhatsapp("99999-8888")).toBeNull();
    expect(normalizarWhatsapp("71 1234")).toBeNull();
    expect(normalizarWhatsapp("(71) 8999-8888")).toBeNull();
    expect(normalizarWhatsapp("")).toBeNull();
  });

  it("o resultado sempre casa com a regex do banco", () => {
    expect(WHATSAPP_E164_REGEX.test("5571999998888")).toBe(true);
    expect(WHATSAPP_E164_REGEX.test("5501999998888")).toBe(false);
  });
});

describe("formatarTelefone", () => {
  it("mostra DDD e número com máscara", () => {
    expect(formatarTelefone("5571999998888")).toBe("(71) 99999-8888");
    expect(formatarTelefone("557133334444")).toBe("(71) 3333-4444");
  });
  it("texto fora do padrão volta como veio", () => {
    expect(formatarTelefone("abc")).toBe("abc");
  });
});

describe("linkWhatsapp", () => {
  it("wa.me com número sem + e texto codificado", () => {
    expect(linkWhatsapp("5571999998888", "Ticket: https://x/c/AB?d=1&e=2")).toBe(
      "https://wa.me/5571999998888?text=Ticket%3A%20https%3A%2F%2Fx%2Fc%2FAB%3Fd%3D1%26e%3D2"
    );
  });
});
