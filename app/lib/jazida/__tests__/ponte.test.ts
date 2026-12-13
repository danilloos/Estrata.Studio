import { describe, expect, it } from "vitest";

import {
  derivarCbr,
  derivarPonte,
  itemKeyParaTipo,
  type PonteEnsaioRow,
} from "../ponte";

/**
 * T-127 — ponte ensaio↔camada (derivação na leitura, pura).
 * Fixture mínima: só os campos que a ponte consome.
 */
function ensaio(tipo: string, resultado: number | string | null): PonteEnsaioRow {
  return { id: crypto.randomUUID(), tipo, resultado_valor: resultado, resultado_unidade: "%" };
}

describe("itemKeyParaTipo (T-127)", () => {
  it("mapeia os 2 slugs do catálogo para itens da matriz", () => {
    expect(itemKeyParaTipo("compactacao_isc_cbr")).toBe("isc_cbr");
    expect(itemKeyParaTipo("granulometria")).toBe("ensaios_caracterizacao");
  });

  it("é case/space-insensitive como o resto do sistema", () => {
    expect(itemKeyParaTipo("  Compactacao_Isc_Cbr ")).toBe("isc_cbr");
  });

  it("retorna null para tipo fora do de-para", () => {
    expect(itemKeyParaTipo("marshall_estabilidade")).toBeNull();
    expect(itemKeyParaTipo("")).toBeNull();
  });
});

describe("derivarCbr (T-127)", () => {
  it("deriva média e mínimo com 1 casa decimal", () => {
    const cbr = derivarCbr([ensaio("compactacao_isc_cbr", 8), ensaio("compactacao_isc_cbr", "12,5")]);
    expect(cbr).toEqual({ n: 2, cbrMedioPct: 10.3, cbrMinimoPct: 8 });
  });

  it("ignora ensaios de outro tipo e resultado não-numérico", () => {
    const cbr = derivarCbr([
      ensaio("granulometria", 42),
      ensaio("compactacao_isc_cbr", null),
      ensaio("compactacao_isc_cbr", "n/d"),
      ensaio("compactacao_isc_cbr", 20),
    ]);
    expect(cbr).toEqual({ n: 1, cbrMedioPct: 20, cbrMinimoPct: 20 });
  });

  it("retorna null sem nenhum CBR utilizável", () => {
    expect(derivarCbr([])).toBeNull();
    expect(derivarCbr([ensaio("granulometria", 42)])).toBeNull();
  });
});

describe("derivarPonte (T-127)", () => {
  it("conta ensaios por item da matriz e deriva o CBR junto", () => {
    const ponte = derivarPonte([
      ensaio("compactacao_isc_cbr", 8),
      ensaio("compactacao_isc_cbr", 12),
      ensaio("granulometria", 42),
      ensaio("rice", 2.5), // fora do de-para — não conta
    ]);
    expect(ponte.contagens.get("isc_cbr")).toBe(2);
    expect(ponte.contagens.get("ensaios_caracterizacao")).toBe(1);
    expect(ponte.contagens.size).toBe(2);
    expect(ponte.cbr).toEqual({ n: 2, cbrMedioPct: 10, cbrMinimoPct: 8 });
  });

  it("ensaio sem resultado utilizável ainda conta como evidência na matriz", () => {
    const ponte = derivarPonte([ensaio("compactacao_isc_cbr", null)]);
    expect(ponte.contagens.get("isc_cbr")).toBe(1);
    expect(ponte.cbr).toBeNull();
  });

  it("sem ensaios mapeados → contagens vazias e cbr null", () => {
    const ponte = derivarPonte([ensaio("dui", 5)]);
    expect(ponte.contagens.size).toBe(0);
    expect(ponte.cbr).toBeNull();
  });
});
