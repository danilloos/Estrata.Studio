/**
 * Testes do domínio Ciclo de Vida do Pavimento (T-32).
 *
 * Cobertura:
 *   - Camadas do pavimento: ordem bottom-up, camadasAnteriores
 *   - Catálogo de fases: estrutura (3 fases × familia × camada), lookups
 *   - Parâmetros FP: 5 params, ativos Wave 1 (3) vs sem dados (2), mapeamento tipo→param
 *   - Cenários contratuais: 3 cenários, composição de parâmetros (critério de FP)
 *   - computeChecklist: realizado/pendente/atencao/reprovado, prontoParaLiberar
 */

import { describe, it, expect } from "vitest";
import {
  CAMADAS_PAVIMENTO,
  camadaOrdem,
  camadasAnteriores,
  camadasComSpec,
  FASES_CATALOGO,
  getFaseSpec,
  PARAMETROS_FP,
  PARAMETROS_FP_CHAVES,
  parametrosAtivosWave1,
  parametrosSemDadosWave1,
  parametroFromTipoEnsaio,
  PARAMETROS_POR_CENARIO,
  isCenarioContratual,
  parametrosDoCenario,
  computeChecklist,
} from "../index";

// ----------------------------------------------------------------------------
// Camadas do pavimento
// ----------------------------------------------------------------------------

describe("Camadas do pavimento", () => {
  it("tem 4 camadas em ordem bottom-up (subleito → capa)", () => {
    expect(CAMADAS_PAVIMENTO).toEqual(["subleito", "sub_base", "base", "capa"]);
  });

  it("camadaOrdem retorna índice bottom-up", () => {
    expect(camadaOrdem("subleito")).toBe(0);
    expect(camadaOrdem("sub_base")).toBe(1);
    expect(camadaOrdem("base")).toBe(2);
    expect(camadaOrdem("capa")).toBe(3);
  });

  it("camadasAnteriores lista inferiores (sequência construtiva)", () => {
    expect(camadasAnteriores("subleito")).toEqual([]);
    expect(camadasAnteriores("sub_base")).toEqual(["subleito"]);
    expect(camadasAnteriores("base")).toEqual(["subleito", "sub_base"]);
    expect(camadasAnteriores("capa")).toEqual([
      "subleito",
      "sub_base",
      "base",
    ]);
  });
});

// ----------------------------------------------------------------------------
// Catálogo de fases
// ----------------------------------------------------------------------------

describe("Catálogo de fases (FASES_CATALOGO)", () => {
  it("inclui fase de dosagem para misturas_asfalticas sem FP", () => {
    const dosagem = getFaseSpec("dosagem", "misturas_asfalticas");
    expect(dosagem).not.toBeNull();
    expect(dosagem!.ensaios.length).toBeGreaterThan(0);
    expect(dosagem!.parametros_fp).toEqual([]);
    expect(dosagem!.ancora).toBe("projeto_dosagem");
  });

  it("fase de usinagem tem parâmetros FP granul + teor", () => {
    const usinagem = getFaseSpec("usinagem", "misturas_asfalticas");
    expect(usinagem).not.toBeNull();
    expect(usinagem!.parametros_fp).toEqual(
      expect.arrayContaining(["granulometria", "teor_betume"])
    );
    expect(usinagem!.ancora).toBe("lote_usinagem");
  });

  it("aplicação em subleito é solos_agregados sem FP", () => {
    const subleito = getFaseSpec("aplicacao", "solos_agregados", "subleito");
    expect(subleito).not.toBeNull();
    expect(subleito!.camada).toBe("subleito");
    expect(subleito!.familia).toBe("solos_agregados");
    expect(subleito!.parametros_fp).toEqual([]);
    expect(subleito!.ancora).toBe("aplicacao_cbuq");
  });

  it("aplicação em base (CBUQ) tem FP grau_compactacao", () => {
    const base = getFaseSpec("aplicacao", "misturas_asfalticas", "base");
    expect(base).not.toBeNull();
    expect(base!.parametros_fp).toContain("grau_compactacao");
  });

  it("aplicação em capa tem FP completo (GC + IRI + seguranca)", () => {
    const capa = getFaseSpec("aplicacao", "misturas_asfalticas", "capa");
    expect(capa).not.toBeNull();
    expect(capa!.parametros_fp).toEqual(
      expect.arrayContaining(["grau_compactacao", "iri_conforto", "seguranca"])
    );
  });

  it("camada é obrigatória para aplicacao; ignorada para usinagem", () => {
    // usinagem sem camada funciona
    expect(getFaseSpec("usinagem", "misturas_asfalticas", "base")).not.toBeNull();
    // aplicacao sem camada retorna null
    expect(
      getFaseSpec("aplicacao", "misturas_asfalticas", null)
    ).toBeNull();
  });

  it("getFaseSpec retorna null para combinação inexistente", () => {
    expect(getFaseSpec("aplicacao", "ligantes", "base")).toBeNull();
    expect(getFaseSpec("dosagem", "solos_agregados")).toBeNull();
  });

  it("camadasComSpec lista camadas com spec para uma familia", () => {
    expect(camadasComSpec("misturas_asfalticas")).toEqual(
      expect.arrayContaining(["base", "capa"])
    );
    expect(camadasComSpec("solos_agregados")).toEqual(
      expect.arrayContaining(["subleito", "sub_base"])
    );
  });

  it("cada ensaio obrigatório tem tipo + fe_code + norma + label", () => {
    for (const fase of FASES_CATALOGO) {
      for (const e of fase.ensaios) {
        expect(e.tipo).toBeTruthy();
        expect(e.fe_code).toMatch(/^FE\d+$/);
        expect(e.norma).toBeTruthy();
        expect(e.label).toBeTruthy();
      }
    }
  });
});

// ----------------------------------------------------------------------------
// Parâmetros FP
// ----------------------------------------------------------------------------

describe("Parâmetros FP", () => {
  it("tem exatamente 5 parâmetros canônicos", () => {
    expect(PARAMETROS_FP_CHAVES).toEqual([
      "granulometria",
      "teor_betume",
      "grau_compactacao",
      "iri_conforto",
      "seguranca",
    ]);
    expect(PARAMETROS_FP).toHaveLength(5);
  });

  it("3 parâmetros ativos em Wave 1 (granul/teor/GC)", () => {
    const ativos = parametrosAtivosWave1();
    expect(ativos.map((p) => p.chave)).toEqual([
      "teor_betume",
      "granulometria",
      "grau_compactacao",
    ]);
  });

  it("2 parâmetros sem dados Wave 1 (IRI/seguranca)", () => {
    const semDados = parametrosSemDadosWave1();
    expect(semDados.map((p) => p.chave)).toEqual(["iri_conforto", "seguranca"]);
  });

  it("grau_compactacao tem LSE 101 e LIE 97", () => {
    const gc = PARAMETROS_FP.find((p) => p.chave === "grau_compactacao")!;
    expect(gc.lse).toBe(101);
    expect(gc.lie).toBe(97);
  });

  it("parametroFromTipoEnsaio mapeia teor_de_ligante → teor_betume", () => {
    expect(parametroFromTipoEnsaio("teor_de_ligante")).toBe("teor_betume");
    expect(parametroFromTipoEnsaio("TEOR_DE_LIGANTE")).toBe("teor_betume");
  });

  it("parametroFromTipoEnsaio mapeia grau_compactacao → grau_compactacao", () => {
    expect(parametroFromTipoEnsaio("grau_compactacao")).toBe(
      "grau_compactacao"
    );
  });

  it("parametroFromTipoEnsaio retorna null para ensaio não-FP", () => {
    expect(parametroFromTipoEnsaio("caracterizacao_cap_50_70")).toBeNull();
    expect(parametroFromTipoEnsaio("dui")).toBeNull();
  });

  it("granulometria é multi-peneira", () => {
    const granul = PARAMETROS_FP.find((p) => p.chave === "granulometria")!;
    expect(granul.multipeneira).toBe(true);
  });
});

// ----------------------------------------------------------------------------
// Cenários contratuais (critério de FP)
// ----------------------------------------------------------------------------

describe("Cenários contratuais", () => {
  it("usinagem_aplicacao tem todos os 5 parâmetros", () => {
    expect(PARAMETROS_POR_CENARIO.usinagem_aplicacao).toHaveLength(5);
  });

  it("so_usinagem tem granul + teor (2)", () => {
    expect(parametrosDoCenario("so_usinagem")).toEqual([
      "granulometria",
      "teor_betume",
    ]);
  });

  it("so_aplicacao tem GC + IRI + seguranca (3)", () => {
    expect(parametrosDoCenario("so_aplicacao")).toEqual([
      "grau_compactacao",
      "iri_conforto",
      "seguranca",
    ]);
  });

  it("isCenarioContratual typeguard", () => {
    expect(isCenarioContratual("usinagem_aplicacao")).toBe(true);
    expect(isCenarioContratual("so_usinagem")).toBe(true);
    expect(isCenarioContratual("invalido")).toBe(false);
  });
});

// ----------------------------------------------------------------------------
// computeChecklist
// ----------------------------------------------------------------------------

describe("computeChecklist", () => {
  it("retorna null para (fase, familia, camada) sem spec", () => {
    expect(computeChecklist("dosagem", "ligantes", null, [])).toBeNull();
  });

  it("marca todos como pendente quando não há ensaios realizados", () => {
    const result = computeChecklist(
      "usinagem",
      "misturas_asfalticas",
      null,
      []
    )!;
    expect(result.resumo.total).toBe(2);
    expect(result.resumo.pendentes).toBe(2);
    expect(result.resumo.ok).toBe(0);
    expect(result.prontoParaLiberar).toBe(false);
  });

  it("marca ok quando ensaio realizado e aprovado", () => {
    const result = computeChecklist("usinagem", "misturas_asfalticas", null, [
      { tipo: "teor_de_ligante", parecer: "aprovado" },
      { tipo: "granulometria", parecer: "aprovado" },
    ])!;
    expect(result.resumo.ok).toBe(2);
    expect(result.resumo.pendentes).toBe(0);
    expect(result.prontoParaLiberar).toBe(true);
  });

  it("marca atencao quando ensaio em_curso (realizado mas não avaliado)", () => {
    const result = computeChecklist("usinagem", "misturas_asfalticas", null, [
      { tipo: "teor_de_ligante", parecer: "em_curso" },
    ])!;
    const teor = result.itens.find((i) => i.obrigatorio.tipo === "teor_de_ligante")!;
    expect(teor.estado).toBe("atencao");
    expect(teor.realizado).toBe(true);
  });

  it("marca reprovado quando ensaio reprovado", () => {
    const result = computeChecklist("usinagem", "misturas_asfalticas", null, [
      { tipo: "teor_de_ligante", parecer: "reprovado" },
    ])!;
    const teor = result.itens.find((i) => i.obrigatorio.tipo === "teor_de_ligante")!;
    expect(teor.estado).toBe("reprovado");
    expect(result.prontoParaLiberar).toBe(false);
  });

  it("match de tipo é case-insensitive", () => {
    const result = computeChecklist("usinagem", "misturas_asfalticas", null, [
      { tipo: "TEOR_DE_LIGANTE", parecer: "aprovado" },
      { tipo: " Granulometria ", parecer: "aprovado" },
    ])!;
    expect(result.resumo.ok).toBe(2);
  });

  it("checklist de aplicacao requer camada", () => {
    // sem camada → null
    expect(
      computeChecklist("aplicacao", "misturas_asfalticas", null, [])
    ).toBeNull();
    // com camada base → funciona
    const base = computeChecklist(
      "aplicacao",
      "misturas_asfalticas",
      "base",
      []
    );
    expect(base).not.toBeNull();
    expect(base!.camada).toBe("base");
  });

  it("checklist parcial (1 de 2 ok) não está prontoParaLiberar", () => {
    const result = computeChecklist("usinagem", "misturas_asfalticas", null, [
      { tipo: "teor_de_ligante", parecer: "aprovado" },
      // granulometria pendente
    ])!;
    expect(result.resumo.ok).toBe(1);
    expect(result.resumo.pendentes).toBe(1);
    expect(result.prontoParaLiberar).toBe(false);
  });

  it("ensaio realizado sem parecer (null) fica em atencao", () => {
    const result = computeChecklist("usinagem", "misturas_asfalticas", null, [
      { tipo: "teor_de_ligante", parecer: null },
    ])!;
    expect(result.itens[0].estado).toBe("atencao");
  });
});

// ----------------------------------------------------------------------------
// Controle tecnológico das camadas estruturais (subleito/sub_base/base)
//
// Adendo (2026-08-09): o pavimento não se resume à capa asfáltica. Subleito,
// sub-base e base são cidadãos de primeira classe do controle tecnológico,
// com ensaios obrigatórios próprios mesmo sem FP.
// ----------------------------------------------------------------------------

describe("Controle tecnológico das camadas estruturais", () => {
  it("subleito tem controle completo: caracterização + compactação/ISC + GC", () => {
    const subleito = getFaseSpec("aplicacao", "solos_agregados", "subleito")!;
    const tipos = subleito.ensaios.map((e) => e.tipo);
    expect(tipos).toEqual(
      expect.arrayContaining([
        "caracterizacao_solo",
        "compactacao_isc_cbr",
        "grau_compactacao_subleito",
      ])
    );
    expect(subleito.ensaios.length).toBeGreaterThanOrEqual(3);
    // subleito não tem FP (método estatístico DNIT é só CBUQ)
    expect(subleito.parametros_fp).toEqual([]);
  });

  it("sub_base tem controle completo incluindo resistência (cimentadas)", () => {
    const subBase = getFaseSpec("aplicacao", "solos_agregados", "sub_base")!;
    const tipos = subBase.ensaios.map((e) => e.tipo);
    expect(tipos).toEqual(
      expect.arrayContaining([
        "caracterizacao_solo",
        "compactacao_isc_cbr",
        "grau_compactacao_subleito",
        "resistencia_compressao_base",
      ])
    );
    expect(subBase.ensaios.length).toBeGreaterThanOrEqual(4);
    expect(subBase.parametros_fp).toEqual([]);
  });

  it("base CBUQ tem FP (grau_compactacao) — distinta de base estabilizada", () => {
    const base = getFaseSpec("aplicacao", "misturas_asfalticas", "base")!;
    expect(base.parametros_fp).toContain("grau_compactacao");
    expect(base.familia).toBe("misturas_asfalticas");
  });

  it("camadas estruturais têm norma de origem documentada em cada ensaio", () => {
    for (const camada of ["subleito", "sub_base"] as const) {
      const spec = getFaseSpec("aplicacao", "solos_agregados", camada)!;
      for (const e of spec.ensaios) {
        expect(e.norma).toMatch(/DNER|DNIT|ABNT|PAV/);
      }
    }
  });

  it("checklist de subleito requer 3 ensaios para prontoParaLiberar", () => {
    // apenas 2 de 3 → não pronto
    const parcial = computeChecklist("aplicacao", "solos_agregados", "subleito", [
      { tipo: "caracterizacao_solo", parecer: "aprovado" },
      { tipo: "compactacao_isc_cbr", parecer: "aprovado" },
    ])!;
    expect(parcial.resumo.ok).toBe(2);
    expect(parcial.prontoParaLiberar).toBe(false);

    // 3 de 3 → pronto
    const completo = computeChecklist("aplicacao", "solos_agregados", "subleito", [
      { tipo: "caracterizacao_solo", parecer: "aprovado" },
      { tipo: "compactacao_isc_cbr", parecer: "aprovado" },
      { tipo: "grau_compactacao_subleito", parecer: "aprovado" },
    ])!;
    expect(completo.prontoParaLiberar).toBe(true);
  });
});
