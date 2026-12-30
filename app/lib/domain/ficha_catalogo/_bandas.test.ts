/**
 * Testes do agrupamento por bandas (T-40.B Phase 1).
 */
import { FE09_GRANULOMETRIA_AGREGADOS } from "./FE09_granulometria_agregados";
import { describe, it, expect } from "vitest";
import {
  BANDA_LABELS,
  BANDA_HEADER,
  prefixToBanda,
  agruparPorBanda,
} from "./_bandas";
import type { Campo } from "./_types";

function makeCampo(name: string, label?: string): Campo {
  return {
    name,
    label: label ?? name,
    tipo: "number",
  };
}

describe("bandas — título próprio do campo", () => {
  it("FE09: a cápsula fica em Umidade higroscópica, não em CAP 50/70", () => {
    const grupos = agruparPorBanda([...FE09_GRANULOMETRIA_AGREGADOS.atributos, ...FE09_GRANULOMETRIA_AGREGADOS.resultado_bruto]);
    expect(grupos.map((g) => g.banda)).not.toContain("CAP 50/70");
    expect(grupos.find((g) => g.banda === "Umidade higroscópica")?.campos.map((c) => c.name)).toEqual(["cap_g", "cap_umido_g", "cap_seco_g"]);
  });
});

describe("bandas — prefixToBanda", () => {
  it("cada um dos 13 prefixos Wave 1 resolve para sua banda", () => {
    const cases: Array<[string, string]> = [
      ["cap_massa_amostra", "CAP 50/70"],
      ["dui_massa_seca", "DUI"],
      ["sonda_profundidade", "Sonda"],
      ["dn_leitura_inicial", "Densímetro"],
      ["rice_gmm", "Rice"],
      ["tl_teor_bruto", "Teor de Ligante"],
      ["gr_passante_10", "Granulometria"],
      ["ms_cp1_estabilidade", "Marshall"],
      ["vol_vv", "Volumetria"],
      ["isc_status_global", "Classificação ISC"],
      ["comp_massa_umida", "Compactação"],
      ["cbr_valor", "CBR"],
      ["exp_expansao", "Expansão"],
    ];
    for (const [name, expected] of cases) {
      expect(prefixToBanda(name)).toBe(expected);
    }
  });

  it("atributos (sem prefixo) vão para BANDA_HEADER", () => {
    expect(prefixToBanda("usina")).toBe(BANDA_HEADER);
    expect(prefixToBanda("placa")).toBe(BANDA_HEADER);
    expect(prefixToBanda("ligante")).toBe(BANDA_HEADER);
    expect(prefixToBanda("teor_projeto")).toBe(BANDA_HEADER);
    expect(prefixToBanda("faixa_granulometrica")).toBe(BANDA_HEADER);
  });

  it("string vazia resolve para BANDA_HEADER", () => {
    expect(prefixToBanda("")).toBe(BANDA_HEADER);
  });

  it("campo com prefixo parecido mas não exato (ex.: `ms` sem `_`)", () => {
    // `ms_` é prefixo; `msfoo` não — não deve casar.
    expect(prefixToBanda("msfoo")).toBe(BANDA_HEADER);
    expect(prefixToBanda("mstest")).toBe(BANDA_HEADER);
  });

  it("match mais específico: `tl_teor` casa com `tl_` mesmo tendo substring `_teor`", () => {
    expect(prefixToBanda("tl_teor")).toBe("Teor de Ligante");
  });
});

describe("bandas — BANDA_LABELS coverage", () => {
  it("BANDA_LABELS tem 13 entradas Wave 1", () => {
    expect(Object.keys(BANDA_LABELS).length).toBe(13);
  });

  it("todas as bandas têm label não-vazio", () => {
    for (const label of Object.values(BANDA_LABELS)) {
      expect(label.length).toBeGreaterThan(0);
    }
  });

  it("BANDA_LABELS é imutável (Object.freeze)", () => {
    expect(Object.isFrozen(BANDA_LABELS)).toBe(true);
  });
});

describe("bandas — agruparPorBanda", () => {
  it("lista vazia retorna vazio", () => {
    expect(agruparPorBanda([])).toEqual([]);
  });

  it("campos de uma única banda → 1 grupo", () => {
    const campos = [
      makeCampo("cap_massa_amostra"),
      makeCampo("cap_massa_recipiente"),
    ];
    const grupos = agruparPorBanda(campos);
    expect(grupos.length).toBe(1);
    expect(grupos[0].banda).toBe("CAP 50/70");
    expect(grupos[0].campos.length).toBe(2);
  });

  it("atributos + resultado_bruto: BANDA_HEADER vem primeiro", () => {
    const campos = [
      makeCampo("tl_teor_bruto"),
      makeCampo("usina"),
      makeCampo("ms_cp1_estabilidade"),
      makeCampo("placa"),
    ];
    const grupos = agruparPorBanda(campos);
    expect(grupos[0].banda).toBe(BANDA_HEADER);
    expect(grupos[0].campos.length).toBe(2); // usina + placa
  });

  it("preserva ordem de primeiro-match dentro de cada banda", () => {
    const campos = [
      makeCampo("tl_m14"),
      makeCampo("ms_cp1_estabilidade"),
      makeCampo("tl_m16"),
      makeCampo("ms_cp2_estabilidade"),
    ];
    const grupos = agruparPorBanda(campos);
    expect(grupos[0].banda).toBe("Teor de Ligante");
    expect(grupos[0].campos.map((c) => c.name)).toEqual([
      "tl_m14",
      "tl_m16",
    ]);
    expect(grupos[1].banda).toBe("Marshall");
    expect(grupos[1].campos.map((c) => c.name)).toEqual([
      "ms_cp1_estabilidade",
      "ms_cp2_estabilidade",
    ]);
  });

  it("FE20 completo: 6 bandas (tl+gr+ms+rice+vol+isc) na ordem", () => {
    const campos = [
      makeCampo("tl_m14"),
      makeCampo("gr_passante_10"),
      makeCampo("ms_cp1_estabilidade"),
      makeCampo("rice_gmm"),
      makeCampo("vol_vv"),
      makeCampo("isc_status_global"),
    ];
    const grupos = agruparPorBanda(campos);
    const bandas = grupos.map((g) => g.banda);
    expect(bandas).toEqual([
      "Teor de Ligante",
      "Granulometria",
      "Marshall",
      "Rice",
      "Volumetria",
      "Classificação ISC",
    ]);
  });

  it("FE02 completo: 4 bandas (comp+cbr+exp+isc)", () => {
    const campos = [
      makeCampo("comp_massa_umida"),
      makeCampo("cbr_valor"),
      makeCampo("exp_expansao"),
      makeCampo("isc_status"),
    ];
    const grupos = agruparPorBanda(campos);
    const bandas = grupos.map((g) => g.banda);
    expect(bandas).toEqual([
      "Compactação",
      "CBR",
      "Expansão",
      "Classificação ISC",
    ]);
  });

  it("BANDA_HEADER sempre primeiro mesmo quando aparece no meio", () => {
    const campos = [
      makeCampo("tl_m14"),
      makeCampo("usina"), // Cabeçalho no meio
      makeCampo("ms_cp1"),
    ];
    const grupos = agruparPorBanda(campos);
    expect(grupos[0].banda).toBe(BANDA_HEADER);
    expect(grupos[1].banda).toBe("Teor de Ligante");
    expect(grupos[2].banda).toBe("Marshall");
  });
});
