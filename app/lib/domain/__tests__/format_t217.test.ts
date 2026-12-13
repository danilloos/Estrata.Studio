import { describe, it, expect } from "vitest";
import { isIsoDate, semAcento } from "../format";

describe("lib/domain/format — semAcento (T-217 achado 11)", () => {
  it("tira acento e põe em minúsculas", () => {
    expect(semAcento("Praça de Pedágio")).toBe("praca de pedagio");
    expect(semAcento("AÇÃO")).toBe("acao");
  });

  it("não mexe em espaço, pontuação nem dígito", () => {
    expect(semAcento("  Km 12,5 - BR-101 ")).toBe("  km 12,5 - br-101 ");
  });

  it("string vazia continua vazia", () => {
    expect(semAcento("")).toBe("");
  });
});

describe("lib/domain/format — isIsoDate (T-217 achado 11, 7 cópias idênticas)", () => {
  it("aceita yyyy-mm-dd", () => {
    expect(isIsoDate("2026-07-29")).toBe(true);
  });

  it("recusa formato fora do padrão", () => {
    expect(isIsoDate("29/07/2026")).toBe(false);
    expect(isIsoDate("2026-7-29")).toBe(false);
    expect(isIsoDate("2026-07-29T10:30")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });

  it("recusa mês inválido", () => {
    expect(isIsoDate("2026-13-01")).toBe(false);
  });

  it("mantém o contrato antigo: dia 30/02 passa (Date.parse faz rollover)", () => {
    expect(isIsoDate("2026-02-30")).toBe(true);
  });
});
