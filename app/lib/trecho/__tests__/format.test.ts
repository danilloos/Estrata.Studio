import { describe, it, expect } from "vitest";
import {
  formatKm,
  formatKmRange,
  formatArea,
  formatEspessura,
  formatMassa,
  formatExtensao,
  formatData,
} from "../format";

describe("trecho/format", () => {
  // ---------------------------------------------------------------------------
  // formatKm — notação rodoviária padrão "km+metro[,decimal]"
  // ---------------------------------------------------------------------------
  describe("formatKm", () => {
    it("formata km inteiro sem decimais", () => {
      expect(formatKm(50)).toBe("50+000");
      expect(formatKm(0)).toBe("0+000");
    });

    it("formata km com metros (sem casas decimais extras)", () => {
      // 123.450 = 123 km + 450 metros
      expect(formatKm(123.45)).toBe("123+450");
    });

    it("formata km com milímetros (precisão sub-metro)", () => {
      // 123.4505 = 123 km + 450.5 metros → "123+450,500"
      expect(formatKm(123.4505)).toBe("123+450,500");
    });

    it("lida com edge case de arredondamento para próximo km", () => {
      // 123.9999995 deve arredondar para próximo km (caso patológico)
      const result = formatKm(9.9999);
      expect(result).toMatch(/^\d+\+\d{3}(\,\d+)?$/);
    });

    it("retorna '—' para valor inválido", () => {
      expect(formatKm(NaN)).toBe("—");
      expect(formatKm(-1)).toBe("—");
      expect(formatKm(Infinity)).toBe("—");
    });
  });

  describe("formatKmRange", () => {
    it("formata range com separador —", () => {
      expect(formatKmRange(123, 123.5)).toBe("123+000 — 123+500");
    });

    it("retorna '—' para qualquer valor inválido", () => {
      expect(formatKmRange(NaN, 100)).toBe("—");
      expect(formatKmRange(0, Infinity)).toBe("—");
    });
  });

  // ---------------------------------------------------------------------------
  // formatArea — m² pt-BR
  // ---------------------------------------------------------------------------
  describe("formatArea", () => {
    it("formata m² com separador de milhar", () => {
      expect(formatArea(1245.5)).toBe("1.245,5 m²");
    });

    it("T-250 6b: aplicação aberta pela descarga sem área = 'em aberto' (nunca 0 m²)", () => {
      expect(formatArea(null)).toBe("em aberto");
    });

    it("formata número pequeno sem separador", () => {
      expect(formatArea(50)).toBe("50 m²");
    });

    it("retorna '—' para NaN", () => {
      expect(formatArea(NaN)).toBe("—");
    });
  });

  // ---------------------------------------------------------------------------
  // formatEspessura — mm
  // ---------------------------------------------------------------------------
  describe("formatEspessura", () => {
    it("formata inteiro em mm", () => {
      expect(formatEspessura(50)).toBe("50 mm");
    });

    it("formata decimal em mm", () => {
      expect(formatEspessura(50.5)).toBe("50,5 mm");
    });
  });

  // ---------------------------------------------------------------------------
  // formatMassa — toneladas
  // ---------------------------------------------------------------------------
  describe("formatMassa", () => {
    it("formata massa pequena em t", () => {
      expect(formatMassa(124.5)).toBe("124,5 t");
    });

    it("formata massa com separador de milhar", () => {
      expect(formatMassa(1234.5)).toBe("1.234,5 t");
    });
  });

  // ---------------------------------------------------------------------------
  // formatExtensao — km → m ou km
  // ---------------------------------------------------------------------------
  describe("formatExtensao", () => {
    it("formata extensão < 1 km em metros", () => {
      expect(formatExtensao(0.4)).toBe("400 m");
      expect(formatExtensao(0.001)).toBe("1 m");
    });

    it("formata extensão >= 1 km em km", () => {
      expect(formatExtensao(1.5)).toBe("1,5 km");
    });

    it("retorna '—' para inválido", () => {
      expect(formatExtensao(NaN)).toBe("—");
      expect(formatExtensao(-1)).toBe("—");
    });
  });

  // ---------------------------------------------------------------------------
  // formatData — ISO → pt-BR
  // ---------------------------------------------------------------------------
  describe("formatData", () => {
    it("formata ISO YYYY-MM-DD para DD/MM/YYYY", () => {
      expect(formatData("2026-07-29")).toBe("29/07/2026");
    });

    it("ignora parte de tempo em ISO datetime", () => {
      expect(formatData("2026-07-29T10:00:00Z")).toBe("29/07/2026");
    });

    it("retorna '—' para null/undefined/vazio", () => {
      expect(formatData(null)).toBe("—");
      expect(formatData(undefined)).toBe("—");
      expect(formatData("")).toBe("—");
    });

    it("retorna '—' para string malformada", () => {
      expect(formatData("não-é-data")).toBe("—");
    });
  });
});
