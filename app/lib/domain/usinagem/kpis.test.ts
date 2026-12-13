import { describe, it, expect } from "vitest";
import { calcularUsinagemKpis, type UsinagemKpiRow } from "./kpis";

/**
 * T-108 — testes do cálculo puro de KPIs de usinagem.
 */

function row(overrides: Partial<UsinagemKpiRow> = {}): UsinagemKpiRow {
  return {
    status: "valido",
    teor_ligante_aferido: null,
    teor_ligante_alvo: null,
    ...overrides,
  };
}

describe("calcularUsinagemKpis — taxa de reprovação", () => {
  it("lista vazia não divide por zero", () => {
    expect(calcularUsinagemKpis([])).toEqual({
      lotesAvaliados: 0,
      lotesReprovados: 0,
      taxaReprovacaoPercent: null,
      lotesComTeor: 0,
      desvioMedioTeorPP: null,
    });
  });

  it("rascunho não conta no denominador (ainda não avaliado)", () => {
    const kpis = calcularUsinagemKpis([
      row({ status: "rascunho" }),
      row({ status: "rascunho" }),
    ]);
    expect(kpis.lotesAvaliados).toBe(0);
    expect(kpis.taxaReprovacaoPercent).toBeNull();
  });

  it("bloqueado conta como reprovado; valido e liberado não", () => {
    const kpis = calcularUsinagemKpis([
      row({ status: "bloqueado" }),
      row({ status: "valido" }),
      row({ status: "liberado" }),
      row({ status: "rascunho" }), // fora do denominador
    ]);
    expect(kpis.lotesAvaliados).toBe(3); // exclui o rascunho
    expect(kpis.lotesReprovados).toBe(1);
    expect(kpis.taxaReprovacaoPercent).toBeCloseTo(33.3, 1);
  });

  it("liberado NÃO conta como reprovado — decisão humana superou o bloqueio", () => {
    const kpis = calcularUsinagemKpis([
      row({ status: "liberado" }),
      row({ status: "liberado" }),
    ]);
    expect(kpis.lotesReprovados).toBe(0);
    expect(kpis.taxaReprovacaoPercent).toBe(0);
  });

  it("todos bloqueados = 100%", () => {
    const kpis = calcularUsinagemKpis([
      row({ status: "bloqueado" }),
      row({ status: "bloqueado" }),
    ]);
    expect(kpis.taxaReprovacaoPercent).toBe(100);
  });
});

describe("calcularUsinagemKpis — desvio médio de teor", () => {
  it("lote sem teor aferido ou sem alvo não entra no cálculo", () => {
    const kpis = calcularUsinagemKpis([
      row({ teor_ligante_aferido: null, teor_ligante_alvo: 5.0 }),
      row({ teor_ligante_aferido: 5.2, teor_ligante_alvo: null }),
    ]);
    expect(kpis.lotesComTeor).toBe(0);
    expect(kpis.desvioMedioTeorPP).toBeNull();
  });

  it("desvio é sempre positivo (valor absoluto) mesmo quando aferido < alvo", () => {
    const kpis = calcularUsinagemKpis([
      row({ teor_ligante_aferido: 4.8, teor_ligante_alvo: 5.0 }),
    ]);
    expect(kpis.desvioMedioTeorPP).toBe(0.2);
  });

  it("média de múltiplos lotes", () => {
    const kpis = calcularUsinagemKpis([
      row({ teor_ligante_aferido: 5.3, teor_ligante_alvo: 5.0 }), // 0.3
      row({ teor_ligante_aferido: 4.9, teor_ligante_alvo: 5.0 }), // 0.1
      row({ teor_ligante_aferido: 5.0, teor_ligante_alvo: 5.0 }), // 0.0
    ]);
    expect(kpis.lotesComTeor).toBe(3);
    expect(kpis.desvioMedioTeorPP).toBeCloseTo(0.133, 3);
  });

  it("desvio e taxa de reprovação são independentes um do outro", () => {
    const kpis = calcularUsinagemKpis([
      row({
        status: "rascunho",
        teor_ligante_aferido: 5.5,
        teor_ligante_alvo: 5.0,
      }),
    ]);
    // fora do denominador da taxa, mas dentro do desvio (tem teor + alvo)
    expect(kpis.lotesAvaliados).toBe(0);
    expect(kpis.lotesComTeor).toBe(1);
    expect(kpis.desvioMedioTeorPP).toBe(0.5);
  });
});
