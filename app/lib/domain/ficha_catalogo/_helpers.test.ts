/**
 * Testes do _helpers (T-40.0).
 *
 * Cobre as 4 funções exported: `calcular`, `validar`, `getSpec`, `buildZodSchema`.
 *
 * Como `getSpec` depende do `FICHA_CATALOG` (em index.ts), criamos specs
 * locais de teste para isolar o teste de FE17 (que ainda será declarado).
 */
import { describe, it, expect } from "vitest";
import { z } from "zod";
import {
  calcular,
  validar,
  buildZodSchema,
  camposObrigatoriosVazios,
  mensagemCompletude,
  buildFieldSchema,
  getSpec,
  isCampoTravado,
  comDefaultsDeSelect,
  mesclarValoresCalculo,
  projectTableValues,
  validarMaxLinhasLog,
} from "./_helpers";
import type { FichaSpec, Campo, Formula } from "./_types";

// ----------------------------------------------------------------------------
// Fixtures
// ----------------------------------------------------------------------------

function buildSimpleSpec(
  campos: Campo[],
  formulas: Formula[]
): FichaSpec {
  return {
    fe_code: "TEST",
    familia: "ligantes",
    titulo: "Test Spec",
    norma_principal: "TEST-NORM",
    descricao_brief: "spec de teste",
    regras_r: [],
    atributos: [],
    resultado_bruto: campos,
    formulas,
  };
}

const specComFormula: FichaSpec = buildSimpleSpec(
  [
    {
      name: "r1",
      label: "Réplica 1",
      tipo: "number",
      required: true,
    },
    {
      name: "r2",
      label: "Réplica 2",
      tipo: "number",
      required: true,
    },
    {
      name: "r3",
      label: "Réplica 3",
      tipo: "number",
      required: true,
    },
  ],
  [
    {
      id: "test_media",
      output: "media",
      formula_tex: "\\frac{r_1+r_2+r_3}{3}",
      formula_expr: "(r1+r2+r3)/3",
      vars: [
        { campo: "r1", descricao: "réplica 1" },
        { campo: "r2", descricao: "réplica 2" },
        { campo: "r3", descricao: "réplica 3" },
      ],
      norma: "TEST",
    },
  ]
);

// ----------------------------------------------------------------------------
// calcular
// ----------------------------------------------------------------------------

describe("calcular — execução de fórmulas", () => {
  it("calcula média simples com 3 réplicas", () => {
    const result = calcular(specComFormula, { r1: 64, r2: 66, r3: 65 });
    expect(result.media).toBe(65);
  });

  it("propaga null quando réplica está faltando", () => {
    const result = calcular(specComFormula, { r1: 64, r2: 66 });
    expect(result.media).toBeNull();
  });

  it("fórmula encadeada: a saída da primeira vira input da segunda", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      formulas: [
        {
          id: "step1",
          output: "soma",
          formula_tex: "r_1+r_2",
          formula_expr: "r1+r2",
          vars: [],
        },
        {
          id: "step2",
          output: "dobro_soma",
          formula_tex: "2 \\cdot soma",
          formula_expr: "2 * soma",
          vars: [{ campo: "soma", descricao: "saída do step1" }],
        },
      ],
    };
    const result = calcular(spec, { r1: 10, r2: 20 });
    expect(result.soma).toBe(30);
    expect(result.dobro_soma).toBe(60);
  });
});

// ----------------------------------------------------------------------------
// validar
// ----------------------------------------------------------------------------

describe("validar — regras de inconsistência", () => {
  it("passa sem inconsistências quando regra retorna true", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "r1",
          label: "Réplica 1",
          tipo: "number",
          validations: [
            {
              tipo: "range",
              severidade: "erro",
              mensagem: "r1 deve ser >= 0",
              regra: (ctx) => Number(ctx.value) >= 0,
            },
          ],
        },
      ],
    };
    const result = validar(spec, { r1: 5 });
    expect(result).toEqual([]);
  });

  it("falha com inconsistência quando regra retorna false", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "r1",
          label: "Réplica 1",
          tipo: "number",
          validations: [
            {
              tipo: "range",
              severidade: "erro",
              mensagem: "r1 deve ser >= 0",
              regra: (ctx) => Number(ctx.value) >= 0,
            },
          ],
        },
      ],
    };
    const result = validar(spec, { r1: -1 });
    expect(result).toHaveLength(1);
    expect(result[0].campo).toBe("r1");
    expect(result[0].severidade).toBe("erro");
    expect(result[0].mensagem).toBe("r1 deve ser >= 0");
  });

  it("múltiplas regras em mesmo campo geram múltiplas inconsistências", () => {
    // Regra range + regra consistency independentes (ambas falham p/ r1=NaN).
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "r1",
          label: "Réplica 1",
          tipo: "number",
          validations: [
            {
              tipo: "range",
              severidade: "erro",
              mensagem: "r1 deve ser número",
              regra: (ctx) =>
                typeof ctx.value === "number" &&
                Number.isFinite(ctx.value as number),
            },
            {
              tipo: "consistency",
              severidade: "alerta",
              mensagem: "r1 deve ser > 0",
              regra: (ctx) => Number(ctx.value) > 0,
            },
          ],
        },
      ],
    };
    // Passando string não-numérica falha ambas as regras.
    const result = validar(spec, { r1: "abc" });
    expect(result).toHaveLength(2);
    expect(result.map((r) => r.severidade)).toEqual(["erro", "alerta"]);
  });

  it("exceção em regra gera alerta defensivo", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "r1",
          label: "Réplica 1",
          tipo: "number",
          validations: [
            {
              tipo: "logic",
              severidade: "erro",
              mensagem: "nunca dispara",
              regra: () => {
                throw new Error("bug");
              },
            },
          ],
        },
      ],
    };
    const result = validar(spec, { r1: 5 });
    expect(result).toHaveLength(1);
    expect(result[0].severidade).toBe("alerta");
  });
});

// ----------------------------------------------------------------------------
// buildZodSchema
// ----------------------------------------------------------------------------

describe("buildZodSchema — geração dinâmica de schema", () => {
  it("gera schema number + select corretamente", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "idade",
          label: "Idade",
          tipo: "number",
          required: true,
          min: 0,
          max: 120,
        },
        {
          name: "metodo",
          label: "Método",
          tipo: "select",
          required: true,
          options: [
            { value: "MUFLA", label: "Mufla" },
            { value: "FORNO", label: "Forno" },
          ],
        },
      ],
    };

    const schema = buildZodSchema(spec);
    expect(schema.safeParse({ idade: 30, metodo: "MUFLA" }).success).toBe(true);
    expect(
      schema.safeParse({ idade: 30, metodo: "INEXISTENTE" }).success
    ).toBe(false);
    expect(schema.safeParse({ idade: 200, metodo: "MUFLA" }).success).toBe(
      false
    );
  });

  it("campo não-required torna-se opcional", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "observacao",
          label: "Observação",
          tipo: "text",
          required: false,
        },
      ],
    };
    const schema = buildZodSchema(spec);
    // Omitir observacao deve passar
    expect(schema.safeParse({}).success).toBe(true);
  });

  it("aplica pattern em text", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "codigo",
          label: "Código",
          tipo: "text",
          required: true,
          pattern: "^[A-Z]{3}$",
        },
      ],
    };
    const schema = buildZodSchema(spec);
    expect(schema.safeParse({ codigo: "ABC" }).success).toBe(true);
    expect(schema.safeParse({ codigo: "abc" }).success).toBe(false);
  });

  it("table_9peneiras: schema validado (T-40.B Phase 2a)", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "granulometria",
          label: "Granulometria",
          tipo: "table_9peneiras",
          required: true,
        },
      ],
    };
    const schema = buildZodSchema(spec);
    // Aceita record<string, number> dentro de retida_acumulada
    expect(
      schema.safeParse({
        granulometria: { retida_acumulada: { "5_8": 10, "200": 5 } },
      }).success
    ).toBe(true);
    // Rejeita se retida_acumulada faltar
    expect(
      schema.safeParse({ granulometria: { peneira_4: 10 } }).success
    ).toBe(false);
    // Rejeita valores não-numéricos
    expect(
      schema.safeParse({
        granulometria: { retida_acumulada: { "5_8": "abc" } },
      }).success
    ).toBe(false);
    // Rejeita valores > 100 (fora faixa percentual)
    expect(
      schema.safeParse({
        granulometria: { retida_acumulada: { "5_8": 150 } },
      }).success
    ).toBe(false);
  });

  it("table_replicates: schema validado (T-40.B Phase 2a)", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "marshall",
          label: "Marshall CPs",
          tipo: "table_replicates",
          required: true,
        },
      ],
    };
    const schema = buildZodSchema(spec);
    // Aceita record<string, record<string, number>> (CPs × leituras)
    expect(
      schema.safeParse({
        marshall: {
          values: {
            cp1: { estabilidade: 12.5, fluxo: 3.0 },
            cp2: { estabilidade: 12.0, fluxo: 2.8 },
          },
        },
      }).success
    ).toBe(true);
    // Rejeita se `values` faltar
    expect(schema.safeParse({ marshall: { cp1: 12.5 } }).success).toBe(false);
  });

  it("polynomial_lookup: schema validado (T-40.B Phase 2a)", () => {
    const spec: FichaSpec = {
      ...specComFormula,
      resultado_bruto: [
        {
          name: "curva",
          label: "Curva calibração",
          tipo: "polynomial_lookup",
          required: true,
        },
      ],
    };
    const schema = buildZodSchema(spec);
    // Aceita array de points com x,y numéricos (>=2 pontos)
    expect(
      schema.safeParse({
        curva: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] },
      }).success
    ).toBe(true);
    // Rejeita <2 pontos
    expect(
      schema.safeParse({ curva: { points: [{ x: 0, y: 0 }] } }).success
    ).toBe(false);
  });
});

// ----------------------------------------------------------------------------
// buildFieldSchema (função exposta para testes isolados)
// ----------------------------------------------------------------------------

describe("buildFieldSchema — tipos individuais", () => {
  const cases: Array<{ tipo: Campo["tipo"]; valid: unknown; invalid: unknown }> =
    [
      { tipo: "number", valid: "42", invalid: "abc" },
      { tipo: "boolean", valid: true, invalid: "not-a-bool" },
      { tipo: "date", valid: "2026-01-15", invalid: "15/01/2026" },
      { tipo: "time", valid: "14:30", invalid: "14h30" },
    ];

  for (const { tipo, valid, invalid } of cases) {
    it(`${tipo}: aceita ${JSON.stringify(valid)} rejeita ${JSON.stringify(invalid)}`, () => {
      const campo: Campo = {
        name: "x",
        label: "X",
        tipo: tipo as Campo["tipo"],
        required: true,
      };
      const schema = buildFieldSchema(campo);
      expect(schema.safeParse(valid).success).toBe(true);
      expect(schema.safeParse(invalid).success).toBe(false);
    });
  }
});

describe("buildFieldSchema — mensagens de limite em português (D-03b)", () => {
  const msgs = (campo: Campo, v: unknown) => {
    const r = buildFieldSchema(campo).safeParse(v);
    return r.success ? [] : r.error.issues.map((i) => i.message);
  };
  const num = (extra: Partial<Campo>): Campo => ({ name: "x", label: "X", tipo: "number", required: true, ...extra });

  it("acima do máximo: 'Deve ser menor ou igual a 100'", () => {
    expect(msgs(num({ max: 100 }), 120)).toEqual(["Deve ser menor ou igual a 100"]);
  });
  it("abaixo do mínimo: 'Deve ser maior ou igual a 0'", () => {
    expect(msgs(num({ min: 0 }), -1)).toEqual(["Deve ser maior ou igual a 0"]);
  });
  it("limite formatado em pt-BR (milhar e vírgula)", () => {
    expect(msgs(num({ max: 1000.5 }), 2000)).toEqual(["Deve ser menor ou igual a 1.000,5"]);
  });
  it("granulometria (9 peneiras) acima de 100", () => {
    const campo: Campo = { name: "g", label: "G", tipo: "table_9peneiras", required: true };
    expect(msgs(campo, { retida_acumulada: { "5_8": 120 } })).toEqual(["Deve ser menor ou igual a 100"]);
    expect(msgs(campo, { retida_acumulada: { "5_8": -3 } })).toEqual(["Deve ser maior ou igual a 0"]);
  });
});

// ----------------------------------------------------------------------------
// getSpec — testado em FE17_cap_50_70.test.ts (Phase 3) com FICHA_CATALOG real
// ----------------------------------------------------------------------------

describe("getSpec — lookup via FICHA_CATALOG", () => {
  it("retorna null para código não-catalogado (FE99)", () => {
    expect(getSpec("FE99")).toBeNull();
  });

  it("retorna null para string vazia", () => {
    expect(getSpec("")).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// isCampoTravado — estado "travada" da grade (T-80)
// ----------------------------------------------------------------------------

function buildCampo(overrides: Partial<Campo>): Campo {
  return {
    name: "campo_teste",
    label: "Campo teste",
    tipo: "number",
    ...overrides,
  };
}

describe("isCampoTravado", () => {
  it("campo sem `travado` nunca está travado", () => {
    const campo = buildCampo({});
    expect(isCampoTravado(campo, {})).toBe(false);
  });

  it("`travado: true` está sempre travado, com ou sem valores", () => {
    const campo = buildCampo({ travado: true });
    expect(isCampoTravado(campo, {})).toBe(true);
    expect(isCampoTravado(campo, { qualquer: 1 })).toBe(true);
  });

  it("`travado: { ateExistir }` travado quando pré-requisito ausente", () => {
    const campo = buildCampo({ travado: { ateExistir: "massa_seca" } });
    expect(isCampoTravado(campo, {})).toBe(true);
    expect(isCampoTravado(campo, { massa_seca: null })).toBe(true);
  });

  it("`travado: { ateExistir }` libera quando pré-requisito tem valor", () => {
    const campo = buildCampo({ travado: { ateExistir: "massa_seca" } });
    expect(isCampoTravado(campo, { massa_seca: 123.4 })).toBe(false);
  });

  it("`travado: { ateExistir }` libera com valor 0 (falsy mas presente)", () => {
    const campo = buildCampo({ travado: { ateExistir: "contador" } });
    expect(isCampoTravado(campo, { contador: 0 })).toBe(false);
  });
});

describe("comDefaultsDeSelect — default de select exibido também vale no estado (revisão final T-187)", () => {
  const campos: Campo[] = [
    { name: "faixa", label: "Faixa", tipo: "select", default: "B_19", options: [{ value: "B_19", label: "B" }] },
    { name: "metodo", label: "Método", tipo: "select", default: "SOXHLET", options: [{ value: "SOXHLET", label: "S" }] },
    { name: "teor_projeto", label: "Teor", tipo: "number", default: 5 },
    { name: "sem_default", label: "X", tipo: "select", options: [{ value: "a", label: "A" }] },
  ];

  it("preenche só os selects com default ausentes; number com default não entra (não é exibido)", () => {
    expect(comDefaultsDeSelect(campos, {})).toEqual({ faixa: "B_19", metodo: "SOXHLET" });
  });

  it("valor salvo (inclusive null) prevalece sobre o default", () => {
    expect(comDefaultsDeSelect(campos, { faixa: "C_12_5", metodo: null })).toEqual({
      faixa: "C_12_5",
      metodo: null,
    });
  });

  it("não muta o objeto de entrada", () => {
    const salvos = { outra: 1 };
    const r = comDefaultsDeSelect(campos, salvos);
    expect(salvos).toEqual({ outra: 1 });
    expect(r).toEqual({ outra: 1, faixa: "B_19", metodo: "SOXHLET" });
  });
});

describe("camposObrigatoriosVazios (T-204)", () => {
  const spec: FichaSpec = {
    ...specComFormula,
    resultado_bruto: [
      { name: "a", label: "Massa A", tipo: "number" },
      { name: "b", label: "Massa B", tipo: "number", required: true },
      { name: "c", label: "Opcional", tipo: "number", required: false },
      { name: "d", label: "Saída", tipo: "formula_output" },
    ],
  };

  it("lista obrigatórios sem valor (ausente, null, texto vazio)", () => {
    expect(camposObrigatoriosVazios(spec, {}).map((c) => c.name)).toEqual(["a", "b"]);
    expect(camposObrigatoriosVazios(spec, { a: null, b: "" }).map((c) => c.name)).toEqual(["a", "b"]);
  });

  it("zero é valor; opcional e saída calculada não contam", () => {
    expect(camposObrigatoriosVazios(spec, { a: 0, b: 2 })).toEqual([]);
  });
});

// T-227 S2.3: grade e recálculo usam a MESMA mescla; `lim_*` entra por último.
describe("mesclarValoresCalculo", () => {
  const spec = {
    atributos: [{ name: "faixa", tipo: "select", default: "C" }] as never,
    resultado_bruto: [] as never,
  };
  it("semeia defaults de select, junta atributos e bruto e põe os limites por último", () => {
    const v = mesclarValoresCalculo(spec, { a: 1 }, { b: 2, lim_x: 999 }, { lim_x: 5 });
    expect(v).toEqual({ faixa: "C", a: 1, b: 2, lim_x: 5 });
  });
  it("sem spec, só junta e mantém os limites por último", () => {
    expect(mesclarValoresCalculo(null, { lim_y: 1 }, {}, { lim_y: 2 })).toEqual({ lim_y: 2 });
  });
});

// T-227 S3b (FE04): linhas de registro também são projetadas para as fórmulas
// da ficha — `<campo>_n` e `<campo>_<i>_<coluna>` (colunas calculadas incluídas,
// com os lim_* por último).
describe("projectTableValues — table_log_rows", () => {
  const spec = {
    atributos: [],
    resultado_bruto: [
      {
        name: "furos",
        label: "Furos",
        tipo: "table_log_rows",
        required: false,
        logRowsConfig: {
          maxLinhas: 10,
          colunas: [
            { name: "gc", label: "GC", tipo: "number" },
            { name: "ok", label: "OK", tipo: "number", formula_expr: "gc >= lim_gc_min ? 1 : 0" },
          ],
        },
      },
    ],
    formulas: [],
  } as never;

  it("projeta a contagem e cada célula, recalculando as colunas com o limite configurado", () => {
    const v = projectTableValues(spec, { furos: [{ gc: 101 }, { gc: 98, ok: 1 }], lim_gc_min: 100 });
    expect(v.furos_n).toBe(2);
    expect(v.furos_1_gc).toBe(101);
    expect(v.furos_1_ok).toBe(1);
    expect(v.furos_2_ok).toBe(0);
  });

  it("sem linhas: contagem 0 e nenhuma célula", () => {
    const v = projectTableValues(spec, {});
    expect(v.furos_n).toBe(0);
    expect(v.furos_1_gc).toBeNull(); // até maxLinhas, linha vazia = null
  });
});

// T-227 S3b.4b: índice do alias = índice da linha na tela; vazias não contam.
describe("projectTableValues — linha vazia mantém o índice", () => {
  const spec = {
    atributos: [],
    resultado_bruto: [
      {
        name: "furos",
        label: "Furos",
        tipo: "table_log_rows",
        required: false,
        logRowsConfig: {
          maxLinhas: 3,
          colunas: [
            { name: "gc", label: "GC", tipo: "number" },
            { name: "ok", label: "OK", tipo: "number", formula_expr: "gc >= 100 ? 1 : 0" },
          ],
        },
      },
    ],
    formulas: [],
  } as never;

  it("linha 2 vazia: furos_3_* é a terceira linha, furos_2_* é null, _n conta 2", () => {
    const v = projectTableValues(spec, { furos: [{ gc: 101 }, {}, { gc: 90 }] });
    expect(v.furos_n).toBe(2);
    expect(v.furos_1_gc).toBe(101);
    expect(v.furos_2_gc).toBeNull();
    expect(v.furos_2_ok).toBeNull();
    expect(v.furos_3_gc).toBe(90);
    expect(v.furos_3_ok).toBe(0);
  });
});

// T-232 FE12: agregados por coluna numérica das linhas de registro (`<campo>_soma_<col>`, `<campo>_media_<col>`).
describe("projectTableValues — soma e média por coluna das linhas", () => {
  const spec = {
    atributos: [],
    resultado_bruto: [
      {
        name: "graos",
        label: "Grãos",
        tipo: "table_log_rows",
        required: false,
        logRowsConfig: {
          maxLinhas: 5,
          colunas: [
            { name: "nome", label: "Nome", tipo: "text" },
            { name: "c", label: "c", tipo: "number" },
            { name: "razao", label: "razão", tipo: "number", formula_expr: "c / 2" },
          ],
        },
      },
    ],
    formulas: [],
  } as never;

  it("soma e média só das linhas preenchidas com valor numérico; coluna calculada também", () => {
    const v = projectTableValues(spec, { graos: [{ c: 10 }, {}, { c: 20 }, { nome: "x" }] });
    expect(v.graos_n).toBe(3);
    expect(v.graos_soma_c).toBe(30);
    expect(v.graos_media_c).toBe(15);
    expect(v.graos_soma_razao).toBe(15);
    expect(v.graos_media_razao).toBe(7.5);
  });

  it("sem valor numérico na coluna: soma e média nulas (nunca 0 ou NaN); coluna de texto não gera agregado", () => {
    const v = projectTableValues(spec, { graos: [{ nome: "x" }] });
    expect(v.graos_soma_c).toBeNull();
    expect(v.graos_media_c).toBeNull();
    expect("graos_soma_nome" in v).toBe(false);
  });

  it("sem linhas: agregados nulos", () => {
    const v = projectTableValues(spec, {});
    expect(v.graos_soma_c).toBeNull();
    expect(v.graos_media_c).toBeNull();
  });
});

describe("validarMaxLinhasLog", () => {
  const spec = {
    atributos: [],
    resultado_bruto: [
      {
        name: "furos",
        label: "Furos",
        tipo: "table_log_rows",
        required: false,
        logRowsConfig: { maxLinhas: 2, colunas: [{ name: "gc", label: "GC", tipo: "number" }] },
      },
    ],
    formulas: [],
  } as never;

  it("recusa mais linhas preenchidas que maxLinhas", () => {
    expect(validarMaxLinhasLog(spec, { furos: [{ gc: 1 }, { gc: 2 }, { gc: 3 }] })).toMatch(/no máximo 2 linhas/);
  });
  it("aceita exatamente maxLinhas, vazias incluídas", () => {
    expect(validarMaxLinhasLog(spec, { furos: [{ gc: 1 }, {}] })).toBeNull();
  });
  it("conta linhas vazias: índice do alias nunca passa de maxLinhas", () => {
    expect(validarMaxLinhasLog(spec, { furos: [{ gc: 1 }, {}, { gc: 2 }] })).toMatch(/no máximo 2 linhas/);
    expect(validarMaxLinhasLog(spec, { furos: Array.from({ length: 1000 }, () => ({})) })).toMatch(/recebidas 1000/);
  });
  it("sem o campo, sem erro", () => {
    expect(validarMaxLinhasLog(spec, {})).toBeNull();
  });
});

describe("mensagemCompletude (concordância e frases próprias)", () => {
  const campo = (label: string, tipo: "number" | "table_log_rows" = "number") => ({ name: label, label, tipo });
  const base = { ...specComFormula };

  it("um campo: singular; vários: plural", () => {
    expect(mensagemCompletude(base, [campo("Massa A")])).toBe("Falta 1 campo obrigatório para validar: Massa A.");
    expect(mensagemCompletude(base, [campo("Massa A"), campo("Massa B")])).toBe(
      "Faltam 2 campos obrigatórios para validar: Massa A, Massa B."
    );
  });

  it("ficha só de registros: pede ao menos uma linha na tabela", () => {
    expect(mensagemCompletude(base, [campo("Furos (1 linha por furo)", "table_log_rows")])).toBe(
      "Para validar, lance ao menos uma linha em Furos (1 linha por furo)."
    );
  });

  it("índice de forma: frase própria", () => {
    const fe12 = getSpec("FE12")!;
    const vazios = camposObrigatoriosVazios(fe12, {});
    expect(mensagemCompletude(fe12, vazios)).toBe(
      "Para validar, preencha ao menos uma fração: % retido e as medidas dos grãos."
    );
  });
});
