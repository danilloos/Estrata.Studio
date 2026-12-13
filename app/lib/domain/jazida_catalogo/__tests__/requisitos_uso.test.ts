import { describe, it, expect } from "vitest";
import {
  USOS_PAVIMENTACAO,
  REQUISITOS_USO,
  FAIXAS_CBR,
  usoSugeridoPorCbr,
} from "../requisitos_uso";

/**
 * T-119 — requisitos mínimos por uso pretendido + faixas CBR (ET-GEO/03).
 * Espelha SPECS-Pavicycle.studio.md §Jazidas.
 */

describe("T-119 — jazida_catalogo/requisitos_uso", () => {
  it("USOS_PAVIMENTACAO cobre os 5 usos estruturais", () => {
    expect(USOS_PAVIMENTACAO).toEqual(["subleito", "reforco", "sub_base", "base", "estabilizada"]);
  });

  it("REQUISITOS_USO tem exatamente os 6 usos com envelope/pré-requisito", () => {
    expect(Object.keys(REQUISITOS_USO).sort()).toEqual(
      ["base", "estabilizada", "mistura", "reforco", "sub_base", "subleito"].sort(),
    );
  });

  it("subleito e reforço: ISC ≥ 20% e expansão = 0 (PAV/13 + PAV/14)", () => {
    expect(REQUISITOS_USO.subleito.iscMinPct).toBe(20);
    expect(REQUISITOS_USO.subleito.expansaoMaxPct).toBe(0);
    expect(REQUISITOS_USO.reforco.iscMinPct).toBe(20);
    expect(REQUISITOS_USO.reforco.expansaoMaxPct).toBe(0);
    expect(REQUISITOS_USO.subleito.insRefs).toContain("PAV/14");
  });

  it("sub-base FTC: ISC ≥ 40% (PAV/15)", () => {
    expect(REQUISITOS_USO.sub_base.iscMinPct).toBe(40);
    expect(REQUISITOS_USO.sub_base.expansaoMaxPct).toBe(0);
    expect(REQUISITOS_USO.sub_base.insRefs).toEqual(["PAV/15"]);
  });

  it("base estabilizada FATC/solo-brita-cimento: envelope PAV/25 + PAV/16", () => {
    for (const uso of ["base", "estabilizada"] as const) {
      expect(REQUISITOS_USO[uso].llMaxPct).toBe(40);
      expect(REQUISITOS_USO[uso].ipMaxPct).toBe(18);
      expect(REQUISITOS_USO[uso].cimentoMaxPct).toBe(5);
      expect(REQUISITOS_USO[uso].soloSecoMaxPct).toBe(40);
    }
  });

  it("mistura exige o item estudo_mistura da matriz", () => {
    expect(REQUISITOS_USO.mistura.exigeItem).toBe("estudo_mistura");
  });

  describe("FAIXAS_CBR — contiguidade e ordem descendente", () => {
    it("é ordenada do maior CBR para o menor sem overlap nem buraco", () => {
      for (let i = 0; i < FAIXAS_CBR.length - 1; i++) {
        const atual = FAIXAS_CBR[i];
        const proxima = FAIXAS_CBR[i + 1];
        expect(atual.cbrMinPct).toBe(proxima.cbrMaxPct);
      }
    });

    it("termina em 0% (primeira faixa sem teto)", () => {
      expect(FAIXAS_CBR[0]?.cbrMaxPct).toBeUndefined();
      expect(FAIXAS_CBR[FAIXAS_CBR.length - 1]?.cbrMinPct).toBe(0);
    });
  });

  describe("usoSugeridoPorCbr — boundaries ET-GEO/03", () => {
    it.each([
      [20, "sub_base"],
      [25, "sub_base"],
      [19.9, "reforco"],
      [10, "reforco"],
      [9.5, "subleito"],
      [2, "subleito"],
      [1.9, "insuficiente"],
      [0, "insuficiente"],
    ] as const)("CBR %s%% → %s", (cbr, esperado) => {
      expect(usoSugeridoPorCbr(cbr)).toBe(esperado);
    });

    it("NaN cai no fallback insuficiente (nunca lança)", () => {
      expect(usoSugeridoPorCbr(Number.NaN)).toBe("insuficiente");
    });
  });
});
