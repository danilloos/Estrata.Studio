import { describe, it, expect } from "vitest";
import {
  ENSAIO_CATALOGO,
  entriesByFamilia,
  findEntryByTipo,
  isTipoInCatalogForFamilia,
} from "../ensaio_catalogo";
import { isEnsaioEtapa, isEnsaioFamilia } from "@/lib/ensaio/status";
import {
  REGRA_ENSAIOS_OBRIGATORIOS,
  getEnsaiosObrigatorios,
} from "@/lib/pendencia/catalogo_ensaio_obrigatorio";

describe("ensaio_catalogo — T-25+ (Wave 1: 7 FEs/8 entries) + T-67 (concreto_portland: FE07+FE08/2 entries)", () => {
  describe("ENSAIO_CATALOGO — catálogo canônico", () => {
    it("contém exatamente 11 entries (8 Wave 1 + 2 concreto_portland T-67 + densímetro FE33 T-187)", () => {
      expect(ENSAIO_CATALOGO).toHaveLength(11);
    });

    it("todos os tipo_slug são únicos", () => {
      const slugs = ENSAIO_CATALOGO.map((e) => e.tipo_slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    });

    it("união de fe_codes = 9 FEs (7 Wave 1 + FE07 + FE08)", () => {
      const all = new Set<string>();
      for (const e of ENSAIO_CATALOGO) for (const c of e.fe_codes) all.add(c);
      expect([...all].sort()).toEqual(
        ["FE02", "FE07", "FE08", "FE17", "FE19", "FE20", "FE22", "FE33", "FE34"].sort()
      );
    });

    it("toda entry passa typeguards + tem label não-vazio + ≥1 fe_code", () => {
      for (const e of ENSAIO_CATALOGO) {
        expect(isEnsaioFamilia(e.familia)).toBe(true);
        expect(isEnsaioEtapa(e.etapa)).toBe(true);
        expect(e.label.length).toBeGreaterThan(0);
        expect(e.fe_codes.length).toBeGreaterThanOrEqual(1);
      }
    });

    it("grau_compactacao é só da FE22 (testemunho) — a aceitação do lote não usa a FE33 (T-187, política do cliente, asfalto 14)", () => {
      expect(ENSAIO_CATALOGO.filter((e) => e.fe_codes.length > 1)).toHaveLength(0);
      const gc = ENSAIO_CATALOGO.find((e) => e.tipo_slug === "grau_compactacao");
      expect(gc?.fe_codes).toEqual(["FE22"]);
      expect(gc?.obrigatorio_lote).not.toBe(false);
    });

    it("densidade_densimetro_nn é a entry da FE33: controle de processo, fora da aceitação do lote (T-187)", () => {
      const e = findEntryByTipo("densidade_densimetro_nn");
      expect(e?.fe_codes).toEqual(["FE33"]);
      expect(e?.familia).toBe("misturas_asfalticas");
      expect(e?.etapa).toBe("aplicacao");
      expect(e?.obrigatorio_lote).toBe(false);
    });

    it("só a entry da FE33 é marcada como não obrigatória para o lote", () => {
      const naoObrig = ENSAIO_CATALOGO.filter((e) => e.obrigatorio_lote === false);
      expect(naoObrig.map((e) => e.tipo_slug)).toEqual(["densidade_densimetro_nn"]);
    });
  });

  describe("entriesByFamilia — cobertura Wave 1", () => {
    it("misturas_asfalticas → 7 entries (teor + granul + marshall + grau + densímetro + dui + rice)", () => {
      const entries = entriesByFamilia("misturas_asfalticas");
      expect(entries).toHaveLength(7);
      expect(entries.every((e) => e.familia === "misturas_asfalticas")).toBe(true);
    });

    it("solos_agregados → 1 entry (compactacao_isc_cbr)", () => {
      const entries = entriesByFamilia("solos_agregados");
      expect(entries).toHaveLength(1);
      expect(entries[0].tipo_slug).toBe("compactacao_isc_cbr");
    });

    it("ligantes → 1 entry (caracterizacao_cap_50_70)", () => {
      const entries = entriesByFamilia("ligantes");
      expect(entries).toHaveLength(1);
      expect(entries[0].tipo_slug).toBe("caracterizacao_cap_50_70");
    });

    it("concreto_portland → 2 entries (compressao_axial FE07 + tracao_flexao FE08 — T-67)", () => {
      const entries = entriesByFamilia("concreto_portland");
      expect(entries).toHaveLength(2);
      expect(entries.map((e) => e.tipo_slug).sort()).toEqual([
        "compressao_axial",
        "tracao_flexao",
      ]);
    });

    it("geral → [] (familia cross-family sem entries Wave 1)", () => {
      expect(entriesByFamilia("geral")).toEqual([]);
    });
  });

  describe("findEntryByTipo — lookup case-insensitive + trim", () => {
    it("match exato", () => {
      const e = findEntryByTipo("rice");
      expect(e?.tipo_slug).toBe("rice");
      expect(e?.norma).toBe("DNIT 427/2020-ME (equivalente ASTM D2041)");
    });

    it("CAP cita DNIT 155/131 (espec. DNIT 095/2006-EM), não as DNER canceladas", () => {
      expect(findEntryByTipo("caracterizacao_cap_50_70")?.norma).toBe(
        "DNIT 155/2010-ME · DNIT 131/2010-ME (espec. DNIT 095/2006-EM)"
      );
    });

    it("case-insensitive (RICE / Rice / rIcE)", () => {
      expect(findEntryByTipo("RICE")?.tipo_slug).toBe("rice");
      expect(findEntryByTipo("Rice")?.tipo_slug).toBe("rice");
      expect(findEntryByTipo("rIcE")?.tipo_slug).toBe("rice");
    });

    it("trim whitespace ('  teor_de_ligante  ')", () => {
      expect(findEntryByTipo("  teor_de_ligante  ")?.tipo_slug).toBe(
        "teor_de_ligante"
      );
    });

    it("slug desconhecido → null (tipo legacy ou atípico)", () => {
      expect(findEntryByTipo("penetracao_legacy")).toBeNull();
      expect(findEntryByTipo("foo_bar_desconhecido")).toBeNull();
    });

    it("string vazia / só whitespace → null", () => {
      expect(findEntryByTipo("")).toBeNull();
      expect(findEntryByTipo("   ")).toBeNull();
    });
  });

  describe("isTipoInCatalogForFamilia — hint de mismatch do form", () => {
    it("true quando tipo pertence à familia informada", () => {
      expect(
        isTipoInCatalogForFamilia("teor_de_ligante", "misturas_asfalticas")
      ).toBe(true);
      expect(
        isTipoInCatalogForFamilia("compactacao_isc_cbr", "solos_agregados")
      ).toBe(true);
    });

    it("false quando tipo é catalogado mas em OUTRA familia", () => {
      expect(
        isTipoInCatalogForFamilia("teor_de_ligante", "ligantes")
      ).toBe(false);
      expect(
        isTipoInCatalogForFamilia("rice", "solos_agregados")
      ).toBe(false);
    });

    it("false para tipo fora do catálogo (legacy — não aciona hint invasiva)", () => {
      expect(
        isTipoInCatalogForFamilia("tipo_qualquer_legacy", "misturas_asfalticas")
      ).toBe(false);
    });
  });

  describe("consistência com catalogo_ensaio_obrigatorio (T-24.B)", () => {
    // Gate de regressão para a refatoração que faz REGRA_ENSAIOS_OBRIGATORIOS
    // derivar deste catálogo. Se a derivação reproduzir os mesmos arrays
    // canônicos, os testes T-24.B existentes permanecem verdes sem edição.

    it("REGRA_ENSAIOS_OBRIGATORIOS tem 6 regras (familia, etapa)", () => {
      expect(REGRA_ENSAIOS_OBRIGATORIOS).toHaveLength(6);
    });

    it("cada regra derivada espelha entries do catálogo (tipos + fe_codes)", () => {
      // Para cada par (familia, etapa) Wave 1, os tipos e fe_codes da regra
      // devem bater com o agrupamento feito a partir do ENSAIO_CATALOGO.
      const expected = new Map<string, { tipos: string[]; fe_codes: string[] }>();
      for (const e of ENSAIO_CATALOGO) {
        if (e.obrigatorio_lote === false) continue; // controle de processo (FE33)
        const k = `${e.familia}|${e.etapa}`;
        const g = expected.get(k) ?? { tipos: [], fe_codes: [] };
        if (!g.tipos.includes(e.tipo_slug)) g.tipos.push(e.tipo_slug);
        for (const c of e.fe_codes) if (!g.fe_codes.includes(c)) g.fe_codes.push(c);
        expected.set(k, g);
      }

      for (const r of REGRA_ENSAIOS_OBRIGATORIOS) {
        const k = `${r.familia}|${r.etapa}`;
        const exp = expected.get(k);
        expect(exp, `regra ${k} deveria ter correspondência no catálogo`).toBeDefined();
        expect(r.tipos).toEqual(exp!.tipos);
        expect(r.fe_codes).toEqual(exp!.fe_codes);
      }
    });

    it("número de regras = número de pares (familia, etapa) no catálogo", () => {
      const pares = new Set<string>();
      for (const e of ENSAIO_CATALOGO) {
        if (e.obrigatorio_lote !== false) pares.add(`${e.familia}|${e.etapa}`);
      }
      expect(REGRA_ENSAIOS_OBRIGATORIOS.length).toBe(pares.size);
    });
  });
});
