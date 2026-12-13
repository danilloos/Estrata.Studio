import { describe, it, expect } from "vitest";
import {
  REGRA_ENSAIOS_OBRIGATORIOS,
  getEnsaiosObrigatorios,
  etapasComRegraPara,
  inferFamiliaFromTipoLigante,
} from "../catalogo_ensaio_obrigatorio";

// --- Testes ---------------------------------------------------------------

describe("catalogo_ensaio_obrigatorio — T-24.B (Wave 1 crítico, 7 FEs) + T-67 (concreto_portland)", () => {
  describe("REGRA_ENSAIOS_OBRIGATORIOS — catálogo canônico", () => {
    it("contém exatamente 6 regras (Wave 1 + T-67 concreto_portland)", () => {
      expect(REGRA_ENSAIOS_OBRIGATORIOS).toHaveLength(6);
    });

    it("FE20 — misturas_asfalticas/usinagem: teor + gran + marshall", () => {
      const r = getEnsaiosObrigatorios("misturas_asfalticas", "usinagem");
      expect(r).not.toBeNull();
      expect(r!.familia).toBe("misturas_asfalticas");
      expect(r!.etapa).toBe("usinagem");
      expect(r!.tipos).toEqual([
        "teor_de_ligante",
        "granulometria",
        "marshall_estabilidade",
      ]);
      expect(r!.fe_codes).toEqual(["FE20"]);
    });

    it("FE22 — misturas_asfalticas/aplicacao: grau_compactacao (FE33 fica fora, T-187)", () => {
      const r = getEnsaiosObrigatorios("misturas_asfalticas", "aplicacao");
      expect(r).not.toBeNull();
      expect(r!.tipos).toEqual(["grau_compactacao"]);
      // Só o testemunho (FE22) aceita o lote; densímetro (FE33) é controle de processo.
      expect(r!.fe_codes).toEqual(["FE22"]);
    });

    it("FE19+FE34 — misturas_asfalticas/laboratorio: dui + rice", () => {
      const r = getEnsaiosObrigatorios("misturas_asfalticas", "laboratorio");
      expect(r).not.toBeNull();
      expect(r!.tipos).toEqual(["dui", "rice"]);
      expect(r!.fe_codes).toEqual(["FE19", "FE34"]);
    });

    it("FE02 — solos_agregados/laboratorio: compactacao_isc_cbr", () => {
      const r = getEnsaiosObrigatorios("solos_agregados", "laboratorio");
      expect(r).not.toBeNull();
      expect(r!.tipos).toEqual(["compactacao_isc_cbr"]);
      expect(r!.fe_codes).toEqual(["FE02"]);
    });

    it("FE17 — ligantes/laboratorio: caracterizacao_cap_50_70", () => {
      const r = getEnsaiosObrigatorios("ligantes", "laboratorio");
      expect(r).not.toBeNull();
      expect(r!.tipos).toEqual(["caracterizacao_cap_50_70"]);
      expect(r!.fe_codes).toEqual(["FE17"]);
    });

    it("FE07+FE08 — concreto_portland/laboratorio: compressao_axial + tracao_flexao (T-67)", () => {
      const r = getEnsaiosObrigatorios("concreto_portland", "laboratorio");
      expect(r).not.toBeNull();
      expect(r!.tipos).toEqual(["compressao_axial", "tracao_flexao"]);
      expect(r!.fe_codes).toEqual(["FE07", "FE08"]);
    });
  });

  describe("getEnsaiosObrigatorios — lookups", () => {
    it("par sem regra (concreto_portland, usinagem) → null (não inventa requisito)", () => {
      expect(getEnsaiosObrigatorios("concreto_portland", "usinagem")).toBeNull();
    });

    it("par sem regra (geral, qualquer etapa) → null", () => {
      expect(getEnsaiosObrigatorios("geral", "usinagem")).toBeNull();
      expect(getEnsaiosObrigatorios("geral", "aplicacao")).toBeNull();
      expect(getEnsaiosObrigatorios("geral", "laboratorio")).toBeNull();
    });

    it("todos os pares (familia, etapa) com regra (lookup não-null)", () => {
      // 6 regras — cada uma deve voltar non-null.
      expect(getEnsaiosObrigatorios("misturas_asfalticas", "usinagem")).not.toBeNull();
      expect(getEnsaiosObrigatorios("misturas_asfalticas", "aplicacao")).not.toBeNull();
      expect(getEnsaiosObrigatorios("misturas_asfalticas", "laboratorio")).not.toBeNull();
      expect(getEnsaiosObrigatorios("solos_agregados", "laboratorio")).not.toBeNull();
      expect(getEnsaiosObrigatorios("ligantes", "laboratorio")).not.toBeNull();
      expect(getEnsaiosObrigatorios("concreto_portland", "laboratorio")).not.toBeNull();
    });
  });

  describe("etapasComRegraPara — lista etapas relevantes por familia", () => {
    it("misturas_asfalticas → 3 etapas (usinagem + aplicacao + laboratorio)", () => {
      const etapas = etapasComRegraPara("misturas_asfalticas");
      expect(etapas).toHaveLength(3);
      expect(etapas).toContain("usinagem");
      expect(etapas).toContain("aplicacao");
      expect(etapas).toContain("laboratorio");
    });

    it("ligantes → só laboratorio", () => {
      const etapas = etapasComRegraPara("ligantes");
      expect(etapas).toEqual(["laboratorio"]);
    });

    it("solos_agregados → só laboratorio", () => {
      const etapas = etapasComRegraPara("solos_agregados");
      expect(etapas).toEqual(["laboratorio"]);
    });

    it("concreto_portland → só laboratorio (T-67)", () => {
      const etapas = etapasComRegraPara("concreto_portland");
      expect(etapas).toEqual(["laboratorio"]);
    });

    it("familia sem nenhuma regra → []", () => {
      expect(etapasComRegraPara("geral")).toEqual([]);
    });
  });

  describe("inferFamiliaFromTipoLigante — heurística case-insensitive", () => {
    it("CBUQ → misturas_asfalticas", () => {
      expect(inferFamiliaFromTipoLigante("CBUQ IV")).toBe("misturas_asfalticas");
      expect(inferFamiliaFromTipoLigante("cbuq iv")).toBe("misturas_asfalticas");
    });

    it("'Mistura Asfáltica a Quente' → misturas_asfalticas (sem colidir com ligantes)", () => {
      // Ordem das checagens importa: misturas checada antes de ligantes.
      expect(inferFamiliaFromTipoLigante("Mistura Asfáltica a Quente")).toBe(
        "misturas_asfalticas"
      );
    });

    it("PMQ/MRA/Microrrevestimento → misturas_asfalticas", () => {
      expect(inferFamiliaFromTipoLigante("PMQ")).toBe("misturas_asfalticas");
      expect(inferFamiliaFromTipoLigante("MRA")).toBe("misturas_asfalticas");
      expect(inferFamiliaFromTipoLigante("Microrrevestimento")).toBe(
        "misturas_asfalticas"
      );
    });

    it("CAP → ligantes", () => {
      expect(inferFamiliaFromTipoLigante("CAP 50/70")).toBe("ligantes");
      expect(inferFamiliaFromTipoLigante("cap 50/70")).toBe("ligantes");
    });

    it("Emulsão RR-1C → ligantes", () => {
      expect(inferFamiliaFromTipoLigante("Emulsão RR-1C")).toBe("ligantes");
      expect(inferFamiliaFromTipoLigante("Emulsao RR-1C")).toBe("ligantes");
    });

    it("Asfalto-borracha → ligantes", () => {
      expect(inferFamiliaFromTipoLigante("Asfalto-borracha")).toBe("ligantes");
      expect(inferFamiliaFromTipoLigante("Asfalto Borracha")).toBe("ligantes");
    });

    it("Solo arenoso / Brita / Agregado → solos_agregados", () => {
      expect(inferFamiliaFromTipoLigante("Solo arenoso")).toBe("solos_agregados");
      expect(inferFamiliaFromTipoLigante("Brita 25mm")).toBe("solos_agregados");
      expect(inferFamiliaFromTipoLigante("Agregado graduado")).toBe(
        "solos_agregados"
      );
    });

    it("Concreto → concreto_portland (checado antes de solos)", () => {
      expect(inferFamiliaFromTipoLigante("Concreto Portland")).toBe(
        "concreto_portland"
      );
    });

    it("string sem match → null (conservativo)", () => {
      expect(inferFamiliaFromTipoLigante("Foo Bar Desconhecido")).toBeNull();
      expect(inferFamiliaFromTipoLigante("XYZ123")).toBeNull();
    });

    it("string vazia → null", () => {
      expect(inferFamiliaFromTipoLigante("")).toBeNull();
      expect(inferFamiliaFromTipoLigante("   ")).toBeNull();
    });

    it("null/undefined → null (defesa para tipo_ligante ausente)", () => {
      expect(inferFamiliaFromTipoLigante(null)).toBeNull();
      expect(inferFamiliaFromTipoLigante(undefined)).toBeNull();
    });
  });

  describe("type signature — garantias contratuais", () => {
    it("REGRA_ENSAIOS_OBRIGATORIOS é readonly (imutável em runtime)", () => {
      // `as const` no source; tentar push deve falhar em TS e ser no-op em JS.
      // Verificamos só que o array existe e tem formato esperado.
      expect(Array.isArray(REGRA_ENSAIOS_OBRIGATORIOS)).toBe(true);
      expect(REGRA_ENSAIOS_OBRIGATORIOS.length).toBeGreaterThan(0);
      for (const r of REGRA_ENSAIOS_OBRIGATORIOS) {
        expect(typeof r.familia).toBe("string");
        expect(typeof r.etapa).toBe("string");
        expect(Array.isArray(r.tipos)).toBe(true);
        expect(r.tipos.length).toBeGreaterThan(0);
        expect(Array.isArray(r.fe_codes)).toBe(true);
        expect(r.fe_codes.length).toBeGreaterThan(0);
      }
    });
  });
});
