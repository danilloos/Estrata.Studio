import { describe, it, expect } from "vitest";
import { formatBytes, formatDate, formatTimestamp } from "../format";

describe("lib/domain/format — formatDate/formatTimestamp (T-54, extraídas de 13 duplicatas em T-62)", () => {
  describe("formatDate — ISO date/datetime → dd/mm/aaaa", () => {
    it("date-only: 2026-07-29 → 29/07/2026", () => {
      expect(formatDate("2026-07-29")).toBe("29/07/2026");
    });

    it("datetime UTC: descarta a parte de tempo (contrato das listagens)", () => {
      expect(formatDate("2026-07-29T10:30:00Z")).toBe("29/07/2026");
    });

    it("null → null (contrato dos detalhes)", () => {
      expect(formatDate(null)).toBeNull();
    });

    it("string vazia → null", () => {
      expect(formatDate("")).toBeNull();
    });

    it("formato sem 3 partes devolve como está (fallback do split)", () => {
      expect(formatDate("2026-07")).toBe("2026-07");
      expect(formatDate("json")).toBe("json");
    });

    it("quirk herdado das duplicatas: string com 2 hífens é reordenada, não validada", () => {
      // "não-é-data".split("-") tem 3 partes truthy → vira "data/é/não".
      // Comportamento byte-a-byte das 9 duplicatas originais; documentado,
      // não alterado (inputs reais são ISO do Postgres).
      expect(formatDate("a-b-c")).toBe("c/b/a");
    });
  });

  describe("formatTimestamp — ISO datetime → dd/mm/aaaa hh:mm pt-BR", () => {
    it("formata datetime com dia/mês/ano e hora:minuto", () => {
      // Timestamp fixo com offset zero: a data local varia com o fuso do runtime,
      // mas o formato é estável. pt-BR completo usa vírgula antes da hora
      // ("29/07/2026, 07:30") — comportamento herdado das 4 duplicatas.
      const out = formatTimestamp("2026-07-29T10:30:00Z");
      expect(out).toMatch(/^\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}$/);
    });

    it("null → null", () => {
      expect(formatTimestamp(null)).toBeNull();
    });

    it("inválido devolve como está", () => {
      expect(formatTimestamp("não-é-timestamp")).toBe("não-é-timestamp");
    });
  });
});

describe("formatBytes", () => {
  it("formata B, KB e MB e devolve vazio para null", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(12_600)).toBe("12.3 KB");
    expect(formatBytes(2.4 * 1024 * 1024)).toBe("2.40 MB");
    expect(formatBytes(null)).toBe("");
  });
});
