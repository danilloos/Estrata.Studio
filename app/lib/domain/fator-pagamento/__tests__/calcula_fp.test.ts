/**
 * Testes do serviço calculaFP (T-32).
 *
 * Cobertura:
 *   - Mapeamento ensaio.tipo → parâmetro FP (parametroFromTipoEnsaio)
 *   - Composição de parâmetros por cenário contratual
 *
 * Nota: o `calculaFP` em si faz queries ao DB (getLoteById + listEnsaiosByLote)
 * — sua lógica de orquestração é testada via integração manual/Playwright. A
 * lógica pura (mapeamento, composição de cenário) é testada aqui.
 */

import { describe, it, expect } from "vitest";
import { parametroFromTipoEnsaio } from "@/lib/domain/ciclo_vida_pavimento";
import { parametrosDoCenario } from "@/lib/domain/ciclo_vida_pavimento";

// ----------------------------------------------------------------------------
// Mapeamento ensaio.tipo → parâmetro FP (lógica pura consumida por calculaFP)
// ----------------------------------------------------------------------------

describe("Mapeamento ensaio → parâmetro FP", () => {
  it("teor_de_ligante mapeia para teor_betume", () => {
    expect(parametroFromTipoEnsaio("teor_de_ligante")).toBe("teor_betume");
  });

  it("granulometria mapeia para granulometria", () => {
    expect(parametroFromTipoEnsaio("granulometria")).toBe("granulometria");
  });

  it("grau_compactacao mapeia para grau_compactacao", () => {
    expect(parametroFromTipoEnsaio("grau_compactacao")).toBe("grau_compactacao");
  });

  it("ensaios não-FP retornam null", () => {
    expect(parametroFromTipoEnsaio("caracterizacao_cap_50_70")).toBeNull();
    expect(parametroFromTipoEnsaio("dui")).toBeNull();
    expect(parametroFromTipoEnsaio("rice")).toBeNull();
    expect(parametroFromTipoEnsaio("compactacao_isc_cbr")).toBeNull();
  });

  it("match é case-insensitive", () => {
    expect(parametroFromTipoEnsaio("TEOR_DE_LIGANTE")).toBe("teor_betume");
    expect(parametroFromTipoEnsaio(" Granulometria ")).toBe("granulometria");
  });
});

// ----------------------------------------------------------------------------
// Composição de parâmetros por cenário (consumido por calculaFP)
// ----------------------------------------------------------------------------

describe("Cenários contratuais → parâmetros FP (calculaFP input)", () => {
  it("cenario usinagem_aplicacao tem 5 parâmetros", () => {
    expect(parametrosDoCenario("usinagem_aplicacao")).toHaveLength(5);
  });

  it("cenario so_usinagem tem granul + teor (Wave 1: ambos ativos)", () => {
    const params = parametrosDoCenario("so_usinagem");
    expect(params).toEqual(["granulometria", "teor_betume"]);
    // Em Wave 1, ambos têm FE catalogada → calculaFP consegue calcular
  });

  it("cenario so_aplicacao tem GC (ativo) + IRI/seguranca (sem dados Wave 1)", () => {
    const params = parametrosDoCenario("so_aplicacao");
    expect(params).toEqual([
      "grau_compactacao",
      "iri_conforto",
      "seguranca",
    ]);
    // calculaFP deve incluir GC em paramsComDados e IRI/seguranca em paramsSemDados
  });
});
