/**
 * Testes da projection layer (T-40.B Phase 2a).
 *
 * Valida que `projectTableValues()` extrai corretamente os aliases flat
 * dos campos `table_*` baseados em `Campo.tableConfig`. Estes aliases
 * permitem que fórmulas continuem referenciando nomes flat (ex.:
 * `gr_peneira_5_8`) sem mudança — sem extensão do Pratt parser.
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.3
 */
import { describe, it, expect } from "vitest";
import {
  projectTableValues,
  calcular,
  buildZodSchema,
} from "./_helpers";
import type { FichaSpec, Campo } from "./_types";

// ----------------------------------------------------------------------------
// Specs de teste
// ----------------------------------------------------------------------------

const specGrTableOnly: FichaSpec = {
  fe_code: "FETEST",
  familia: "misturas_asfalticas",
  titulo: "Teste",
  norma_principal: "—",
  descricao_brief: "spec teste",
  regras_r: [],
  atributos: [],
  resultado_bruto: [
    {
      name: "gr_tabela",
      label: "Granulometria",
      tipo: "table_9peneiras",
      tableConfig: {
        rows: ["5_8", "1_2", "3_8", "4", "10", "40", "80", "100", "200"],
        aliasPrefix: "gr_peneira",
      },
    },
  ],
  formulas: [
    {
      id: "f1",
      output: "gr_passando_5_8",
      formula_expr: "100 - gr_peneira_5_8",
      vars: [{ campo: "gr_peneira_5_8", descricao: "retida 5/8" }],
    },
    {
      id: "f2",
      output: "gr_passando_200",
      formula_expr: "100 - gr_peneira_200",
      vars: [{ campo: "gr_peneira_200", descricao: "retida #200" }],
    },
  ],
};

const specMsTableOnly: FichaSpec = {
  fe_code: "FETEST",
  familia: "misturas_asfalticas",
  titulo: "Teste",
  norma_principal: "—",
  descricao_brief: "spec teste",
  regras_r: [],
  atributos: [],
  resultado_bruto: [
    {
      name: "ms_cp_tabela",
      label: "Marshall CPs",
      tipo: "table_replicates",
      tableConfig: {
        rows: ["estabilidade", "fluxo"],
        cols: ["cp1", "cp2", "cp3"],
        aliasPrefix: "ms",
      },
    },
  ],
  formulas: [
    {
      id: "f1",
      output: "ms_fluxo_media",
      formula_expr: "(ms_cp1_fluxo + ms_cp2_fluxo + ms_cp3_fluxo) / 3",
      vars: [],
    },
    {
      id: "f2",
      output: "ms_estabilidade_media",
      formula_expr: "(ms_cp1_estabilidade + ms_cp2_estabilidade + ms_cp3_estabilidade) / 3",
      vars: [],
    },
  ],
};

// ----------------------------------------------------------------------------
// projectTableValues — unit tests
// ----------------------------------------------------------------------------

describe("projectTableValues — table_9peneiras (1D)", () => {
  it("projeta 9 rows para aliases gr_peneira_*", () => {
    const valores = {
      gr_tabela: {
        retida_acumulada: {
          "5_8": 5,
          "1_2": 10,
          "3_8": 15,
          "4": 35,
          "10": 50,
          "40": 70,
          "80": 85,
          "100": 90,
          "200": 95,
        },
      },
    };
    const aliases = projectTableValues(specGrTableOnly, valores);
    expect(aliases.gr_peneira_5_8).toBe(5);
    expect(aliases.gr_peneira_200).toBe(95);
    expect(Object.keys(aliases)).toHaveLength(9);
  });

  it("retorna null para rows ausentes (propaga pelo _safe_eval)", () => {
    const valores = { gr_tabela: { retida_acumulada: { "5_8": 5 } } };
    const aliases = projectTableValues(specGrTableOnly, valores);
    expect(aliases.gr_peneira_5_8).toBe(5);
    expect(aliases.gr_peneira_200).toBeNull();
  });

  it("retorna record vazio se gr_tabela ausente", () => {
    const aliases = projectTableValues(specGrTableOnly, {});
    // Todas as 9 aliases presentes com valor null
    expect(Object.keys(aliases)).toHaveLength(9);
    expect(aliases.gr_peneira_5_8).toBeNull();
  });

  it("retorna record vazio se gr_tabela não for objeto", () => {
    const aliases = projectTableValues(specGrTableOnly, {
      gr_tabela: "invalid",
    });
    expect(aliases.gr_peneira_5_8).toBeNull();
  });
});

describe("projectTableValues — table_replicates (2D)", () => {
  it("projeta cols × rows para aliases ms_{col}_{row}", () => {
    const valores = {
      ms_cp_tabela: {
        values: {
          cp1: { estabilidade: 12.5, fluxo: 3.0 },
          cp2: { estabilidade: 12.0, fluxo: 2.8 },
          cp3: { estabilidade: 12.2, fluxo: 3.2 },
        },
      },
    };
    const aliases = projectTableValues(specMsTableOnly, valores);
    expect(aliases.ms_cp1_estabilidade).toBe(12.5);
    expect(aliases.ms_cp3_fluxo).toBe(3.2);
    // 3 cols × 2 rows = 6 aliases
    expect(Object.keys(aliases)).toHaveLength(6);
  });

  it("retorna null para cells ausentes", () => {
    const valores = {
      ms_cp_tabela: {
        values: { cp1: { estabilidade: 12.5 } },
      },
    };
    const aliases = projectTableValues(specMsTableOnly, valores);
    expect(aliases.ms_cp1_estabilidade).toBe(12.5);
    expect(aliases.ms_cp1_fluxo).toBeNull();
    expect(aliases.ms_cp2_estabilidade).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// Integration: calcular() + projection
// ----------------------------------------------------------------------------

describe("calcular — integração projection layer", () => {
  it("fórmulas referenciam aliases projetados de table_9peneiras", () => {
    const valores = {
      gr_tabela: {
        retida_acumulada: {
          "5_8": 5,
          "200": 95,
        },
      },
    };
    const results = calcular(specGrTableOnly, valores);
    expect(results.gr_passando_5_8).toBe(95);
    expect(results.gr_passando_200).toBe(5);
  });

  it("fórmulas referenciam aliases projetados de table_replicates", () => {
    const valores = {
      ms_cp_tabela: {
        values: {
          cp1: { estabilidade: 12, fluxo: 3 },
          cp2: { estabilidade: 12, fluxo: 3 },
          cp3: { estabilidade: 12, fluxo: 3 },
        },
      },
    };
    const results = calcular(specMsTableOnly, valores);
    expect(results.ms_fluxo_media).toBe(3);
    expect(results.ms_estabilidade_media).toBe(12);
  });

  it("sem tableConfig em nenhum campo → behavior inalterado", () => {
    const spec: FichaSpec = {
      fe_code: "FETEST",
      familia: "misturas_asfalticas",
      titulo: "Teste",
      norma_principal: "—",
      descricao_brief: "",
      regras_r: [],
      atributos: [],
      resultado_bruto: [
        { name: "x", label: "X", tipo: "number" },
        { name: "y", label: "Y", tipo: "number" },
      ],
      formulas: [
        {
          id: "f",
          output: "soma",
          formula_expr: "x + y",
          vars: [],
        },
      ],
    };
    const results = calcular(spec, { x: 2, y: 3 });
    expect(results.soma).toBe(5);
  });
});

// ----------------------------------------------------------------------------
// buildZodSchema — validação dos novos schemas table_*
// ----------------------------------------------------------------------------

describe("buildZodSchema — table_* types (T-40.B Phase 2a)", () => {
  it("table_9peneiras aceita record<string, number>", () => {
    const campo: Campo = {
      name: "gr",
      label: "Granulometria",
      tipo: "table_9peneiras",
    };
    const spec: FichaSpec = {
      ...specGrTableOnly,
      resultado_bruto: [campo],
    };
    const schema = buildZodSchema(spec);
    expect(
      schema.safeParse({ gr: { retida_acumulada: { "5_8": 10 } } }).success
    ).toBe(true);
  });

  it("table_9peneiras rejeita retida_acumulada > 100", () => {
    const spec: FichaSpec = {
      ...specGrTableOnly,
      resultado_bruto: [
        { name: "gr", label: "Gr", tipo: "table_9peneiras" },
      ],
    };
    const schema = buildZodSchema(spec);
    expect(
      schema.safeParse({
        gr: { retida_acumulada: { "5_8": 150 } },
      }).success
    ).toBe(false);
  });

  it("table_replicates aceita nested record<string, record<string, number>>", () => {
    const spec: FichaSpec = {
      ...specMsTableOnly,
      resultado_bruto: [
        { name: "ms", label: "MS", tipo: "table_replicates" },
      ],
    };
    const schema = buildZodSchema(spec);
    expect(
      schema.safeParse({
        ms: { values: { cp1: { estabilidade: 12.5 } } },
      }).success
    ).toBe(true);
  });
});
