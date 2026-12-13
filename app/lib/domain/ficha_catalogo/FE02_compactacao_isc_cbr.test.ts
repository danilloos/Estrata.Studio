/**
 * Testes da spec FE02 — Compactação ISC/CBR e Expansão (DNIT 164/2013-ME).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, titulo, norma, 86 fórmulas)
 *   - Aba 1 Compactação (37 fórmulas): 5 pontos Proctor + stats + ótimo
 *   - Aba 2 (49 fórmulas, T-187): ISC e expansão nos 5 CPs da curva, ISC
 *     final pela curva (DNIT 172/2016-ME §8.2), correção de zero, status
 *     por camada (lim_* do limite_aceite isc_expansao)
 *   - Integração chain (comp_umidade_otima → isc_final)
 *   - getSpec / FICHA_CATALOG lookup
 *   - validar()
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §3 (R5) e §12.
 * Normas: DNIT 164/2013-ME, AASHTO T99/T180, AASHTO T193.
 */
import { describe, it, expect } from "vitest";
import { FE02_COMPACTACAO_ISC_CBR } from "./FE02_compactacao_isc_cbr";
import { calcular, validar, getSpec, buildZodSchema } from "./_helpers";
import { FICHA_CATALOG, isCatalogedDeep, listFeCodes } from "./index";
import type { FichaSpec } from "./_types";

// ----------------------------------------------------------------------------
// Fixtures
// ----------------------------------------------------------------------------
//
// Curva Proctor clássica (sino), ótimo em P3:
//   P1: w=10.55% ρ_seca=1.72
//   P2: w=12.50% ρ_seca=1.81
//   P3: w=14.50% ρ_seca=1.86  ← ótimo
//   P4: w=16.50% ρ_seca=1.82
//   P5: w=18.50% ρ_seca=1.75
//
// Cargas CBR em kN (mesma unidade que carga_padrao): 13.32 kN @2.54 e
// 19.98 kN @5.08 (DNIT 172/2016-ME §4 h) × Tab. 3) → CBR = 100% em todas as
// 6 combinações (carga padrão).
//
// Expansão: leitura_final - leitura_inicial = 0.8mm → 0.8/114.3 = 0.700%
// (altura do CP = 177,8 − 63,5 mm, DNIT 172/2016-ME §4 a)-b)).

// Volume do molde da fixture Proctor: valor SINTÉTICO, passado explícito em
// toda chamada (não depende do default da ficha, que é 2085 cm³ — DNIT
// 164/2013-ME §3 a)-b)). As massas abaixo foram montadas como ρ × 944.
const V = 944;
const PADRAO_254 = 13.32;
const PADRAO_508 = 19.98;

const nominalProctor = {
  volume_cilindro: V,
  cbr_carga_padrao_254: PADRAO_254,
  cbr_carga_padrao_508: PADRAO_508,

  // Aba 1 — 5 pontos Proctor
  comp_solo_umido_p1: 1795.0,
  comp_solo_umido_p2: 1922.2,
  comp_solo_umido_p3: 2010.4,
  comp_solo_umido_p4: 2001.6,
  comp_solo_umido_p5: 1957.6,
  comp_solo_seco_p1: 1623.7,
  comp_solo_seco_p2: 1708.6,
  comp_solo_seco_p3: 1755.8,
  comp_solo_seco_p4: 1718.1,
  comp_solo_seco_p5: 1652.0,
  // P'h do molde (DNIT 164/2013-ME §5.3) = ρh × V, V = 944.
  comp_massa_compactada_p1: 1795.0,
  comp_massa_compactada_p2: 1922.2,
  comp_massa_compactada_p3: 2010.4,
  comp_massa_compactada_p4: 2001.6,
  comp_massa_compactada_p5: 1957.6,
};

// Aba 2 — os 5 CPs da curva (DNIT 172/2016-ME §6.1.4). Carga a 2,54 mm =
// ISC × padrão; a 5,08 mm = 0,9 × ISC × padrão (a 2,54 mm governa).
const PONTOS = [1, 2, 3, 4, 5] as const;

function cbrPorPonto(isc: readonly number[]): Record<string, number> {
  const v: Record<string, number> = {};
  PONTOS.forEach((i, k) => {
    v[`cbr_carga_p${i}_254`] = (isc[k] / 100) * PADRAO_254;
    v[`cbr_carga_p${i}_508`] = ((0.9 * isc[k]) / 100) * PADRAO_508;
  });
  return v;
}

/** Leitura inicial 0,5 mm; final = inicial + expansão (%) × 114,3 mm. */
function expPorPonto(pct: readonly number[]): Record<string, number> {
  const v: Record<string, number> = {};
  PONTOS.forEach((i, k) => {
    v[`exp_leitura_inicial_p${i}`] = 0.5;
    v[`exp_leitura_final_p${i}`] = 0.5 + (pct[k] / 100) * 114.3;
  });
  return v;
}

const nominalCBR: Record<string, unknown> = {
  // ISC 100 % nos 5 pontos (carga = padrão a 2,54 mm)
  ...cbrPorPonto([100, 100, 100, 100, 100]),
  cbr_volume_cp: 2085, // DNIT 172/2016-ME §4 a)-b)
  ...Object.fromEntries(PONTOS.map((i) => [`cbr_massa_umida_p${i}`, 4500])),
};

const nominalExpansao: Record<string, unknown> = {
  // 0,8 mm em 114,3 mm → 0,700 % em todos os pontos
  ...Object.fromEntries(PONTOS.map((i) => [`exp_leitura_inicial_p${i}`, 0.0])),
  ...Object.fromEntries(PONTOS.map((i) => [`exp_leitura_final_p${i}`, 0.8])),
  exp_altura_cp: 114.3, // DNIT 172/2016-ME §4 a)-b)
};

/** As 10 chaves que o leitor genérico (lib/limite_aceite/ficha_gates.ts) injeta para a FE02, defaults da spec §4. */
const LIMITES_TODAS_CAMADAS: Record<string, number> = {
  lim_isc_aterro_corpo_min: 2,
  lim_exp_aterro_corpo_max: 4,
  lim_isc_aterro_camada_final_min: 2,
  lim_exp_aterro_camada_final_max: 2,
  lim_isc_reforco_min: 20,
  lim_exp_reforco_max: 1,
  lim_isc_sub_base_min: 20,
  lim_exp_sub_base_max: 1,
  lim_isc_base_min: 60,
  lim_exp_base_max: 0.5,
};

// Fixture completo (união dos 3 + camada e limites) — usado na maioria dos testes
const nominal: Record<string, unknown> = {
  ...nominalProctor,
  ...nominalCBR,
  ...nominalExpansao,
  camada: "sub_base",
  ...LIMITES_TODAS_CAMADAS,
};

// ----------------------------------------------------------------------------
// Estrutura da spec
// ----------------------------------------------------------------------------

describe("FE02 — estrutura da spec", () => {
  it("fe_code = 'FE02', familia = 'solos_agregados'", () => {
    expect(FE02_COMPACTACAO_ISC_CBR.fe_code).toBe("FE02");
    expect(FE02_COMPACTACAO_ISC_CBR.familia).toBe("solos_agregados");
  });

  it("titulo + norma + descricao não vazios", () => {
    expect(FE02_COMPACTACAO_ISC_CBR.titulo.length).toBeGreaterThan(0);
    expect(FE02_COMPACTACAO_ISC_CBR.norma_principal).toBe(
      "DNIT 164/2013-ME · DNIT 172/2016-ME",
    );
    expect(FE02_COMPACTACAO_ISC_CBR.descricao_brief.length).toBeGreaterThan(0);
  });

  it("tem exatamente 86 fórmulas (37 Aba 1 + 49 Aba 2)", () => {
    expect(FE02_COMPACTACAO_ISC_CBR.formulas).toHaveLength(86);
  });

  it("regras_r inclui R5 (cross-ref spec §3 subleito)", () => {
    expect(FE02_COMPACTACAO_ISC_CBR.regras_r).toContain("R5");
  });

  it("todos os outputs de fórmula são únicos", () => {
    const outputs = FE02_COMPACTACAO_ISC_CBR.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("todas as fórmulas têm id + output + formula_expr + vars + norma não-vazios", () => {
    for (const f of FE02_COMPACTACAO_ISC_CBR.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.norma).toBeTruthy();
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("todos os campos (atributos + resultado_bruto) têm name + label + tipo válidos", () => {
    const all = [
      ...FE02_COMPACTACAO_ISC_CBR.atributos,
      ...FE02_COMPACTACAO_ISC_CBR.resultado_bruto,
    ];
    expect(all.length).toBeGreaterThanOrEqual(40);
    for (const c of all) {
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.label.length).toBeGreaterThan(0);
      expect([
        "text",
        "number",
        "date",
        "time",
        "datetime",
        "select",
        "multiselect",
        "boolean",
        "table_9peneiras",
        "table_replicates",
        "polynomial_lookup",
        "formula_output",
      ]).toContain(c.tipo);
    }
  });

  it("atributos incluem 11 campos header (procedencia, furo, material, energia, camada, etc.)", () => {
    const names = FE02_COMPACTACAO_ISC_CBR.atributos.map((c) => c.name);
    expect(names).toContain("procedencia");
    expect(names).toContain("furo");
    expect(names).toContain("profundidade_m");
    expect(names).toContain("material");
    expect(names).toContain("energia");
    expect(names).toContain("volume_cilindro");
    expect(names).toContain("cbr_carga_padrao_254");
    expect(names).toContain("cbr_carga_padrao_508");
    expect(names).toContain("camada");
    expect(FE02_COMPACTACAO_ISC_CBR.atributos.length).toBe(11);
  });

  // Revisão normativa T-182 (2026-10): defaults seguem o molde e o pistão
  // das normas DNIT. Valores 944 / 2124 / 116,4 / 13,34 / 20,01 vinham de
  // fonte anterior (molde 4" AASHTO T99, molde AASHTO T193, pistão de
  // 19,35 cm²) e não são os das DNIT 164/2013-ME e 172/2016-ME.
  const defaultDe = (campos: readonly { name: string; default?: unknown }[], name: string) =>
    campos.find((c) => c.name === name)?.default as number;
  const defAtributo = (name: string) =>
    defaultDe(FE02_COMPACTACAO_ISC_CBR.atributos, name);
  const defResultado = (name: string) =>
    defaultDe(FE02_COMPACTACAO_ISC_CBR.resultado_bruto, name);
  // Capacidade do molde: Ø 15,24 cm × (17,78 − 6,35) cm (DNIT 164/2013-ME
  // §3 a)-b) e DNIT 172/2016-ME §4 a)-b)).
  const VOLUME_MOLDE_NORMA = (Math.PI * 15.24 ** 2 / 4) * (17.78 - 6.35);
  // Pistão Ø 4,96 cm (DNIT 172/2016-ME §4 h)) → área 19,32 cm².
  const AREA_PISTAO_CM2 = (Math.PI * 4.96 ** 2) / 4;
  const KGF_PARA_KN = 0.00980665;

  it("volume_cilindro default = 2085 cm³ (DNIT 164/2013-ME §3 a)-b), §7.2 a)): ρh = 4170/2085 = 2,000", () => {
    expect(VOLUME_MOLDE_NORMA).toBeCloseTo(2085, -1);
    const volume = defAtributo("volume_cilindro");
    expect(volume).toBe(2085);
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      volume_cilindro: volume,
      comp_massa_compactada_p1: 4170,
      comp_solo_umido_p1: 4170,
      comp_solo_seco_p1: 4170 / 1.1,
    });
    expect(r.comp_densidade_umida_p1).toBeCloseTo(2.0, 3);
    expect(r.comp_densidade_seca_p1).toBeCloseTo(1.8182, 3);
  });

  it("cbr_carga_padrao_254 default = 13,32 kN (DNIT 172/2016-ME §4 h) × Tab. 3: 70,31 kgf/cm² × 19,32 cm²)", () => {
    const padrao = defAtributo("cbr_carga_padrao_254");
    expect(70.31 * AREA_PISTAO_CM2 * KGF_PARA_KN).toBeCloseTo(13.32, 2);
    expect(padrao).toBe(13.32);
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      cbr_carga_padrao_254: padrao,
      cbr_carga_p1_254: 13.32,
    });
    expect(r.cbr_p1_254).toBeCloseTo(100, 2);
  });

  it("cbr_carga_padrao_508 default = 19,98 kN (DNIT 172/2016-ME §4 h) × Tab. 3: 105,46 kgf/cm² × 19,32 cm²)", () => {
    const padrao = defAtributo("cbr_carga_padrao_508");
    expect(105.46 * AREA_PISTAO_CM2 * KGF_PARA_KN).toBeCloseTo(19.98, 2);
    expect(padrao).toBe(19.98);
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      cbr_carga_padrao_508: padrao,
      cbr_carga_p1_508: 19.98,
    });
    expect(r.cbr_p1_508).toBeCloseTo(100, 2);
  });

  it("cbr_volume_cp default = 2085 cm³ (DNIT 172/2016-ME §4 a)-b)): ρ imersão = 4587/2085 = 2,200", () => {
    const volume = defResultado("cbr_volume_cp");
    expect(volume).toBe(2085);
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      cbr_volume_cp: volume,
      cbr_massa_umida_p1: 4587,
    });
    expect(r.isc_densidade_imersao_p1).toBeCloseTo(2.2, 3);
  });

  it("exp_altura_cp default = 114,3 mm (DNIT 172/2016-ME §4 a)-b), §7.2): 2,286/114,3 = 2,000 %", () => {
    // 177,8 mm (molde) − 63,5 mm (disco espaçador)
    expect(177.8 - 63.5).toBeCloseTo(114.3, 5);
    const altura = defResultado("exp_altura_cp");
    expect(altura).toBe(114.3);
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      exp_altura_cp: altura,
      exp_leitura_inicial_p1: 0,
      exp_leitura_final_p1: 2.286,
    });
    expect(r.exp_p1_pct).toBeCloseTo(2.0, 3);
  });

  // DNIT 164/2013-ME §6.1-6.3: 12 (Normal) / 26 (Intermediária) / 55
  // (Modificada) golpes POR CAMADA. O default anterior (25) não
  // correspondia a nenhum método da norma.
  it("num_golpes default = 12 (energia Normal, DNIT 164 §6.1)", () => {
    const golpes = FE02_COMPACTACAO_ISC_CBR.atributos.find(
      (c) => c.name === "num_golpes"
    );
    expect(golpes?.default).toBe(12);
    expect(golpes?.tooltip).toContain("164");
  });

  it("cargas CBR (user inputs) têm max=100 kN (consistência com padrao em kN)", () => {
    const cargaFields = FE02_COMPACTACAO_ISC_CBR.resultado_bruto.filter((c) =>
      c.name.startsWith("cbr_carga_") && !c.name.includes("padrao")
    );
    expect(cargaFields.length).toBe(20); // 5 pontos × 2 penetrações × (lida + corrigida)
    for (const c of cargaFields) {
      expect(c.label).toContain("(kN)");
      expect(c.max).toBe(100);
    }
  });

  it("resultado_bruto contém os 5 pontos Proctor e os mesmos 5 pontos no ISC/expansão", () => {
    const names = FE02_COMPACTACAO_ISC_CBR.resultado_bruto.map((c) => c.name);
    // 5 pontos Proctor
    for (let i = 1; i <= 5; i++) {
      expect(names).toContain(`comp_solo_umido_p${i}`);
      expect(names).toContain(`comp_solo_seco_p${i}`);
    }
    // Os 5 CPs da curva no ISC (DNIT 172/2016-ME §6.1.4) × 2 pen (254, 508)
    for (const i of PONTOS) {
      expect(names).toContain(`cbr_carga_p${i}_254`);
      expect(names).toContain(`cbr_carga_p${i}_508`);
      expect(names).toContain(`cbr_carga_corr_p${i}_254`);
      expect(names).toContain(`cbr_carga_corr_p${i}_508`);
      expect(names).toContain(`cbr_massa_umida_p${i}`);
      expect(names).toContain(`exp_leitura_inicial_p${i}`);
      expect(names).toContain(`exp_leitura_final_p${i}`);
    }
  });

  // Revisão normativa 2026-08-29: as 6 saíram de [DEDUZIDA]. 3 foram
  // confirmadas contra o texto da norma (curva de compactação, DNIT
  // 164/2013-ME §8.2-8.3 e DNIT 172/2016-ME §8.1) e 3 viraram indicador
  // interno explícito (a norma do ensaio não as define).
  it("nenhuma fórmula do FE02 segue marcada como [DEDUZID*]", () => {
    const deduzidas = FE02_COMPACTACAO_ISC_CBR.formulas.filter((f) =>
      f.nota?.includes("[DEDUZID") // cobre [DEDUZIDA] e [DEDUZIDO]
    );
    expect(deduzidas).toEqual([]);
  });

  it("curva de compactação cita a norma que a define (DNIT 164 §8.2/§8.3)", () => {
    const byId = (id: string) =>
      FE02_COMPACTACAO_ISC_CBR.formulas.find((f) => f.id === id);
    expect(byId("comp_densidade_otima")?.norma).toContain("164");
    expect(byId("comp_umidade_otima")?.norma).toContain("164");
  });

  it("indicadores sem norma de ensaio estão rotulados como internos", () => {
    const byId = (id: string) =>
      FE02_COMPACTACAO_ISC_CBR.formulas.find((f) => f.id === id);
    for (const id of ["isc_cbr_classificacao", "isc_densidade_imersao_p1"]) {
      expect(byId(id)?.norma).toBe("indicador interno (não normativo)");
    }
  });

  // Bug corrigido em 2026-08-29: `comp_umidade_otima` devolvia sempre
  // comp_umidade_p3. DNIT 164 §8.3 exige a abscissa DO PONTO de densidade
  // máxima — quando o pico não é o p3, a umidade tem de acompanhar.
  it("comp_umidade_otima acompanha o ponto de densidade máxima (não é fixo em p3)", () => {
    const f = FE02_COMPACTACAO_ISC_CBR.formulas.find(
      (x) => x.id === "comp_umidade_otima"
    );
    expect(f?.formula_expr).toContain("comp_densidade_otima");
    expect(f?.formula_expr).toContain("comp_umidade_p4");
    expect(f?.formula_expr).not.toBe("comp_umidade_p3");
  });

  it("cargas CBR em kN (user inputs) — sem unit mismatch N vs kN", () => {
    const cargaLabels = FE02_COMPACTACAO_ISC_CBR.resultado_bruto
      .filter((c) => c.name.startsWith("cbr_carga_") && !c.name.includes("padrao"))
      .map((c) => c.label);
    for (const label of cargaLabels) {
      expect(label).toMatch(/\(kN\)$/);
      expect(label).not.toMatch(/\(N\)$/);
    }
  });
});

// ----------------------------------------------------------------------------
// ABA 1 — COMPACTAÇÃO (36 fórmulas)
// ----------------------------------------------------------------------------

describe("FE02 — Aba 1 Compactação: água + umidade + densidades (20 fórmulas #1-20)", () => {
  // #1-5 água (5 fórmulas)
  const pontosAgua = [
    { i: 1, esperado: 171.3 },
    { i: 2, esperado: 213.6000 }, // 1922.2 - 1708.6
    { i: 3, esperado: 254.6000 }, // 2010.4 - 1755.8
    { i: 4, esperado: 283.5 },
    { i: 5, esperado: 305.6 },
  ];
  for (const { i, esperado } of pontosAgua) {
    it(`comp_agua_p${i} = úmido - seco ≈ ${esperado}`, () => {
      const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
      expect(r[`comp_agua_p${i}`]).toBeCloseTo(esperado, 2);
    });
  }

  // #6-10 umidade (5 fórmulas)
  const pontosUmidade = [
    { i: 1, esperado: 10.5491 },
    { i: 2, esperado: 12.5015 },
    { i: 3, esperado: 14.5005 },
    { i: 4, esperado: 16.5028 },
    { i: 5, esperado: 18.4988 },
  ];
  for (const { i, esperado } of pontosUmidade) {
    it(`comp_umidade_p${i} ≈ ${esperado}%`, () => {
      const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
      expect(r[`comp_umidade_p${i}`]).toBeCloseTo(esperado, 2);
    });
  }

  // #11-15 densidade_umida (5 fórmulas)
  const pontosDensUmida = [
    { i: 1, esperado: 1.9015 }, // 1795.0/944
    { i: 2, esperado: 2.0362 },
    { i: 3, esperado: 2.1297 },
    { i: 4, esperado: 2.1203 },
    { i: 5, esperado: 2.0737 },
  ];
  for (const { i, esperado } of pontosDensUmida) {
    it(`comp_densidade_umida_p${i} ≈ ${esperado} g/cm³`, () => {
      const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
      expect(r[`comp_densidade_umida_p${i}`]).toBeCloseTo(esperado, 3);
    });
  }

  // #16-20 densidade_seca (5 fórmulas)
  const pontosDensSeca = [
    { i: 1, esperado: 1.7200 },
    { i: 2, esperado: 1.8100 },
    { i: 3, esperado: 1.8600 },
    { i: 4, esperado: 1.8200 },
    { i: 5, esperado: 1.7500 },
  ];
  for (const { i, esperado } of pontosDensSeca) {
    it(`comp_densidade_seca_p${i} ≈ ${esperado} g/cm³ (chain ρ_umida/(1+w/100))`, () => {
      const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
      expect(r[`comp_densidade_seca_p${i}`]).toBeCloseTo(esperado, 2);
    });
  }
});

describe("FE02 — Aba 1 Compactação: estatísticas umidade + densidade_seca (10 fórmulas #21-30)", () => {
  it("comp_umidade_media ≈ 14.51", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_umidade_media).toBeCloseTo(14.5106, 2);
  });
  it("comp_umidade_min ≈ 10.55", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_umidade_min).toBeCloseTo(10.5491, 2);
  });
  it("comp_umidade_max ≈ 18.50", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_umidade_max).toBeCloseTo(18.4988, 2);
  });
  it("comp_umidade_range = max - min ≈ 7.95", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_umidade_range).toBeCloseTo(7.9497, 2);
  });
  it("comp_umidade_stddev (sample) ≈ 3.146", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    // stddev_sample(10.5491, 12.5015, 14.5006, 16.5028, 18.4988) ≈ 3.1461
    expect(r.comp_umidade_stddev).toBeCloseTo(3.1461, 2);
  });
  it("comp_densidade_seca_media ≈ 1.792", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_densidade_seca_media).toBeCloseTo(1.792, 2);
  });
  it("comp_densidade_seca_min ≈ 1.72", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_densidade_seca_min).toBeCloseTo(1.72, 2);
  });
  it("comp_densidade_seca_max ≈ 1.86", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_densidade_seca_max).toBeCloseTo(1.86, 2);
  });
  it("comp_densidade_seca_range = 1.86 - 1.72 = 0.14", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_densidade_seca_range).toBeCloseTo(0.14, 2);
  });
  it("comp_densidade_seca_stddev (sample) ≈ 0.0563", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    // stddev_sample calculado sobre densidades secas com precisão de cadeia (não arredondada)
    // ≈ 0.0563 — fator de tolerância 2 decimalplaces suficiente
    expect(r.comp_densidade_seca_stddev).toBeCloseTo(0.0563, 2);
  });
});

describe("FE02 — Aba 1 Compactação: curva/ótimo (6 fórmulas #31-36)", () => {
  it("comp_densidade_otima = max = 1.86 (ponto P3)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_densidade_otima).toBeCloseTo(1.86, 2);
  });
  it("comp_umidade_otima ≈ 14.50 = umidade do ponto de pico (P3 no nominal)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_umidade_otima).toBeCloseTo(14.5006, 2);
  });
  it("comp_delta_densidade_otima = ótima - média ≈ 0.068", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_delta_densidade_otima).toBeCloseTo(1.86 - 1.792, 2);
  });
  it("comp_ponto_otimo_idx = 3 (P3 tem a densidade máxima)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_ponto_otimo_idx).toBe(3);
  });
  it("comp_valida_curva = 1 (range 0.14 > 0.05)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_valida_curva).toBe(1);
  });
  it("comp_status_otima = 1 (1.86 ∈ [1.6, 2.2])", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    expect(r.comp_status_otima).toBe(1);
  });

  // Edge: curva plana (todos pontos iguais) → valida_curva = 0
  it("comp_valida_curva = 0 quando curva plana (todos pontos iguais)", () => {
    const plana = {
      ...nominal,
      comp_solo_seco_p1: 1700, comp_solo_seco_p2: 1700,
      comp_solo_seco_p3: 1700, comp_solo_seco_p4: 1700,
      comp_solo_seco_p5: 1700,
      comp_solo_umido_p1: 1900, comp_solo_umido_p2: 1900,
      comp_solo_umido_p3: 1900, comp_solo_umido_p4: 1900,
      comp_solo_umido_p5: 1900,
      comp_massa_compactada_p1: 1900, comp_massa_compactada_p2: 1900,
      comp_massa_compactada_p3: 1900, comp_massa_compactada_p4: 1900,
      comp_massa_compactada_p5: 1900,
    };
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, plana);
    expect(r.comp_densidade_seca_range).toBeLessThan(0.001);
    expect(r.comp_valida_curva).toBe(0);
  });

  // Edge: ótima fora da faixa [1.6, 2.2]
  it("comp_status_otima = 0 quando ótima fora de [1.6, 2.2]", () => {
    // Solos muito leves: densidades ~1.3 g/cm³
    const leve = {
      ...nominal,
      comp_solo_seco_p1: 1227.2, // 1.3 × 944
      comp_solo_seco_p2: 1283.8, // 1.36 × 944
      comp_solo_seco_p3: 1321.6, // 1.4 × 944 ← ótima
      comp_solo_seco_p4: 1293.3, // 1.37
      comp_solo_seco_p5: 1227.2, // 1.3
      comp_solo_umido_p1: 1356.4,
      comp_solo_umido_p2: 1444.3,
      comp_solo_umido_p3: 1513.5,
      comp_solo_umido_p4: 1506.7,
      comp_solo_umido_p5: 1454.6,
      comp_massa_compactada_p1: 1356.4,
      comp_massa_compactada_p2: 1444.3,
      comp_massa_compactada_p3: 1513.5,
      comp_massa_compactada_p4: 1506.7,
      comp_massa_compactada_p5: 1454.6,
    };
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, leve);
    expect(r.comp_densidade_otima).toBeLessThan(1.6);
    expect(r.comp_status_otima).toBe(0);
  });

  // Edge: ponto_otimo_idx retorna índice diferente quando p4 é o ótimo
  it("comp_ponto_otimo_idx = 4 quando P4 é o ótimo", () => {
    const otimoEmP4 = {
      ...nominal,
      // Aumenta p4 para ser o ótimo
      comp_solo_seco_p4: 1800,
      comp_solo_umido_p4: 2100,
      comp_massa_compactada_p4: 2100,
    };
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, otimoEmP4);
    expect(r.comp_densidade_seca_p4 as number).toBeGreaterThan(r.comp_densidade_seca_p3 as number);
    expect(r.comp_ponto_otimo_idx).toBe(4);
  });

  // REGRESSÃO do bug corrigido em 2026-08-29 (DNIT 164/2013-ME §8.3): a
  // umidade ótima é a ABSCISSA DO PONTO de densidade máxima. Antes o
  // catálogo devolvia sempre comp_umidade_p3 — quando o pico caía em
  // outro ponto, reportava a umidade errada.
  it("comp_umidade_otima segue o pico para P4 (não fica presa em P3)", () => {
    const otimoEmP4 = {
      ...nominal,
      comp_solo_seco_p4: 1800,
      comp_solo_umido_p4: 2100,
      comp_massa_compactada_p4: 2100,
    };
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, otimoEmP4);
    expect(r.comp_ponto_otimo_idx).toBe(4);
    // Deve ser a umidade do P4, e não mais a do P3.
    expect(r.comp_umidade_otima).toBeCloseTo(
      r.comp_umidade_p4 as number,
      6
    );
    expect(r.comp_umidade_otima).not.toBeCloseTo(
      r.comp_umidade_p3 as number,
      6
    );
  });
});

describe("FE02 — Aba 1: null propagation (chain robustez)", () => {
  it("comp_agua_p1 = null quando solo_umido_p1 = null; densidade úmida = null sem P'h do molde", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      ...nominal,
      comp_solo_umido_p1: null,
      comp_massa_compactada_p1: null,
    });
    expect(r.comp_agua_p1).toBeNull();
    expect(r.comp_umidade_p1).toBeNull();
    expect(r.comp_densidade_umida_p1).toBeNull();
    expect(r.comp_densidade_seca_p1).toBeNull();
  });

  it("comp_densidade_seca_p1 = null quando volume_cilindro = null", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      ...nominal,
      volume_cilindro: null,
    });
    // densidade_umida = P'h / volume_cilindro → null
    expect(r.comp_densidade_umida_p1).toBeNull();
    expect(r.comp_densidade_seca_p1).toBeNull();
  });

  it("comp_umidade_media não falha quando um ponto está null (avg ignora null)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      ...nominal,
      comp_solo_umido_p5: null,
      comp_solo_seco_p5: null,
    });
    // Pontos 1-4 válidos, P5 null → avg() em _safe_eval ignora null e calcula sobre os 4 restantes
    expect(r.comp_agua_p5).toBeNull();
    expect(r.comp_umidade_p5).toBeNull();
    // media = (10.5491 + 12.5015 + 14.5006 + 16.5028) / 4 ≈ 13.513
    expect(r.comp_umidade_media).toBeCloseTo(13.5135, 3);
  });
});

// ----------------------------------------------------------------------------
// T-187 aba 1 — P'h separado da cápsula, segunda cápsula, curva com pico
// (SPECS §Qualidade-Formulas-R3 §4; DNIT 164/2013-ME §5.1, §5.3, §7.1, §7.2 a))
// ----------------------------------------------------------------------------

describe("FE02 — T-187 aba 1: P'h do molde separado da cápsula de umidade", () => {
  const campo = (name: string) =>
    FE02_COMPACTACAO_ISC_CBR.resultado_bruto.find((c) => c.name === name);
  const aba1 = FE02_COMPACTACAO_ISC_CBR.abas?.find((a) => a.id === "compactacao");

  it("P'h = 4200 g com V = 2085 cm³ → ρh = 2,014 g/cm³ (independe da cápsula)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      volume_cilindro: 2085,
      comp_massa_compactada_p1: 4200,
      comp_solo_umido_p1: 85.3, // cápsula: não entra na densidade
      comp_solo_seco_p1: 80.1,
    });
    expect(r.comp_densidade_umida_p1).toBeCloseTo(2.014, 3);
  });

  it("sem P'h do molde a densidade úmida é null (cápsula não substitui)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      volume_cilindro: 2085,
      comp_solo_umido_p1: 85.3,
      comp_solo_seco_p1: 80.1,
    });
    expect(r.comp_densidade_umida_p1).toBeNull();
    expect(r.comp_densidade_seca_p1).toBeNull();
  });

  it("5 inputs comp_massa_compactada_pN: g, 0–10000, decimals 0, required, rótulo e tooltip da norma", () => {
    for (let i = 1; i <= 5; i++) {
      const c = campo(`comp_massa_compactada_p${i}`);
      expect(c, `p${i}`).toBeDefined();
      expect(c?.tipo).toBe("number");
      expect(c?.required).toBe(true);
      expect(c?.min).toBe(0);
      expect(c?.max).toBe(10000);
      expect(c?.decimals).toBe(0);
      expect(c?.label).toBe(`P'h — solo úmido compactado no molde, ponto ${i} (g)`);
      expect(c?.tooltip).toBe(
        "DNIT 164/2013-ME §5.3: massa do molde cheio e rasado menos a tara do molde",
      );
      expect(aba1?.campos).toContain(`comp_massa_compactada_p${i}`);
    }
  });

  it("cápsula 1 relabelada, 2 casas decimais, tooltip sem parêntese desbalanceado", () => {
    for (let i = 1; i <= 5; i++) {
      const u = campo(`comp_solo_umido_p${i}`);
      const s = campo(`comp_solo_seco_p${i}`);
      expect(u?.label).toBe(`Cápsula 1 — solo úmido, ponto ${i} (g)`);
      expect(s?.label).toBe(`Cápsula 1 — solo seco, ponto ${i} (g)`);
      expect(u?.decimals).toBe(2);
      expect(s?.decimals).toBe(2);
      for (const c of [u, s]) {
        const t = c?.tooltip ?? "";
        expect(t.length, c?.name).toBeGreaterThan(0);
        expect((t.match(/\(/g) ?? []).length, c?.name).toBe((t.match(/\)/g) ?? []).length);
      }
    }
  });

  it("densidade úmida cita §7.2 a) e a nota registra a correção T-187", () => {
    const f = FE02_COMPACTACAO_ISC_CBR.formulas.find((x) => x.id === "comp_densidade_umida_p1");
    expect(f?.formula_expr).toBe("comp_massa_compactada_p1 / volume_cilindro");
    expect(f?.norma).toBe("DNIT 164/2013-ME §7.2 a)");
    expect(f?.nota).toContain(
      "Corrigido em 2026-10 (T-187) — antes: comp_solo_umido_pN / volume_cilindro",
    );
  });
});

describe("FE02 — T-187 aba 1: segunda cápsula de umidade (DNIT 164 §5.1)", () => {
  const base = {
    volume_cilindro: 2085,
    comp_massa_compactada_p1: 4200,
    comp_solo_umido_p1: 110,
    comp_solo_seco_p1: 100, // w1 = 10 %
  };

  it("cápsula 2 vazia → umidade só da cápsula 1", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, base);
    expect(r.comp_umidade_p1).toBeCloseTo(10, 6);
  });

  it("cápsula 2 preenchida → umidade é a média das duas cápsulas", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      ...base,
      comp_capsula2_umido_p1: 121,
      comp_capsula2_seco_p1: 100, // w2 = 21 %
    });
    expect(r.comp_umidade_p1).toBeCloseTo(15.5, 6);
  });

  it("cápsula 2 com seco = 0 é ignorada", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      ...base,
      comp_capsula2_umido_p1: 5,
      comp_capsula2_seco_p1: 0,
    });
    expect(r.comp_umidade_p1).toBeCloseTo(10, 6);
  });

  it("vale para os 5 pontos e os inputs são opcionais, 2 casas, na aba 1", () => {
    const aba1 = FE02_COMPACTACAO_ISC_CBR.abas?.find((a) => a.id === "compactacao");
    for (let i = 1; i <= 5; i++) {
      for (const n of [`comp_capsula2_umido_p${i}`, `comp_capsula2_seco_p${i}`]) {
        const c = FE02_COMPACTACAO_ISC_CBR.resultado_bruto.find((x) => x.name === n);
        expect(c, n).toBeDefined();
        expect(c?.required ?? false, n).toBe(false);
        expect(c?.decimals, n).toBe(2);
        expect(aba1?.campos, n).toContain(n);
      }
      const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
        [`comp_solo_umido_p${i}`]: 110,
        [`comp_solo_seco_p${i}`]: 100,
        [`comp_capsula2_umido_p${i}`]: 121,
        [`comp_capsula2_seco_p${i}`]: 100,
      });
      expect(r[`comp_umidade_p${i}`], `p${i}`).toBeCloseTo(15.5, 6);
    }
  });
});

describe("FE02 — T-187 aba 1: curva com pico (DNIT 164 §5.4 e §8.2)", () => {
  // massas de molde (P'h) que dão ρs máxima no ponto pedido; seco da cápsula
  // fixa (w = 10 %) para a umidade não interferir.
  const curva = (rhoSeca: readonly number[]) => {
    const v: Record<string, number> = { volume_cilindro: 2085 };
    rhoSeca.forEach((rho, k) => {
      const i = k + 1;
      v[`comp_massa_compactada_p${i}`] = rho * 1.1 * 2085;
      v[`comp_solo_umido_p${i}`] = 110;
      v[`comp_solo_seco_p${i}`] = 100;
    });
    return v;
  };

  it("máximo em P3 → comp_curva_com_pico = 1", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, curva([1.7, 1.8, 1.9, 1.85, 1.75]));
    expect(r.comp_ponto_otimo_idx).toBe(3);
    expect(r.comp_curva_com_pico).toBe(1);
  });

  it("máximo em P1 → 0 (sem ramo ascendente)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, curva([1.9, 1.85, 1.8, 1.75, 1.7]));
    expect(r.comp_ponto_otimo_idx).toBe(1);
    expect(r.comp_curva_com_pico).toBe(0);
  });

  it("máximo em P5 → 0 (sem ramo descendente)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, curva([1.7, 1.75, 1.8, 1.85, 1.9]));
    expect(r.comp_ponto_otimo_idx).toBe(5);
    expect(r.comp_curva_com_pico).toBe(0);
  });

  it("sem dados → null (nunca finge curva válida)", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, { volume_cilindro: 2085 });
    expect(r.comp_curva_com_pico).toBeNull();
  });

  it("indicador interno na aba 1 e nos outputs principais, declarado após o índice do ótimo", () => {
    const f = FE02_COMPACTACAO_ISC_CBR.formulas;
    const iCurva = f.findIndex((x) => x.id === "comp_curva_com_pico");
    expect(iCurva).toBeGreaterThan(f.findIndex((x) => x.id === "comp_ponto_otimo_idx"));
    expect(f[iCurva].norma).toBe(
      "DNIT 164/2013-ME §5.4 e §8.2 — curva precisa de ramo ascendente e descendente",
    );
    const aba1 = FE02_COMPACTACAO_ISC_CBR.abas?.find((a) => a.id === "compactacao");
    expect(aba1?.campos).toContain("comp_curva_com_pico");
    expect(FE02_COMPACTACAO_ISC_CBR.outputs_principais).toContain("comp_curva_com_pico");
  });
});

// ----------------------------------------------------------------------------
// ABA 2 — ISC/expansão nos 5 CPs da curva (T-187, SPECS §Qualidade-Formulas-R3 §4)
// ----------------------------------------------------------------------------
//
// DNIT 172/2016-ME §6.1.4 e §8.2: o ISC é ensaiado nos próprios CPs da curva
// de compactação e o ISC final é a ordenada da curva ISC × umidade de
// moldagem na umidade ótima. Curva sintética com umidades exatas: V = 1000
// cm³, cápsula 1 com 100 g de solo seco e 100 + w g de úmido → w = 8/10/12/
// 14/16 %; P'h = ρs × (1 + w) × V com ρs = 1,70/1,80/1,90/1,85/1,75 → ótima
// em p3 (w = 12 %).

const W_CURVA = [8, 10, 12, 14, 16];
const RHO_S_CURVA = [1.7, 1.8, 1.9, 1.85, 1.75];
const ISC_CURVA = [30, 45, 60, 50, 40];
const EXP_CURVA = [2.0, 1.5, 0.8, 0.6, 0.4];

function curvaProctor(rhoS: readonly number[] = RHO_S_CURVA): Record<string, unknown> {
  const v: Record<string, unknown> = { volume_cilindro: 1000 };
  PONTOS.forEach((i, k) => {
    v[`comp_solo_seco_p${i}`] = 100;
    v[`comp_solo_umido_p${i}`] = 100 + W_CURVA[k];
    v[`comp_massa_compactada_p${i}`] = rhoS[k] * (1 + W_CURVA[k] / 100) * 1000;
  });
  return v;
}

function comCurva(
  extra: Record<string, unknown> = {},
  isc: readonly number[] = ISC_CURVA,
  exp: readonly number[] = EXP_CURVA,
): Record<string, unknown> {
  return {
    cbr_carga_padrao_254: PADRAO_254,
    cbr_carga_padrao_508: PADRAO_508,
    exp_altura_cp: 114.3,
    cbr_volume_cp: 2085,
    ...curvaProctor(),
    ...cbrPorPonto(isc),
    ...expPorPonto(exp),
    ...extra,
  };
}

const calc = (v: Record<string, unknown>) => calcular(FE02_COMPACTACAO_ISC_CBR, v);
const formulaDe = (id: string) => FE02_COMPACTACAO_ISC_CBR.formulas.find((f) => f.id === id);
const campoDe = (name: string) =>
  [...FE02_COMPACTACAO_ISC_CBR.atributos, ...FE02_COMPACTACAO_ISC_CBR.resultado_bruto].find(
    (c) => c.name === name,
  );

describe("FE02 — T-187 aba 2: campos p1..p5 e camada (DNIT 172/2016-ME §6.1.4)", () => {
  it("nenhum campo ou fórmula de CP A/B/C nem fator de correção multiplicativo", () => {
    const nomes = [
      ...FE02_COMPACTACAO_ISC_CBR.atributos.map((c) => c.name),
      ...FE02_COMPACTACAO_ISC_CBR.resultado_bruto.map((c) => c.name),
      ...FE02_COMPACTACAO_ISC_CBR.formulas.map((f) => f.output),
    ];
    for (const n of nomes) {
      expect(n, n).not.toMatch(/(^|_)[ABC](_|$)/);
      expect(n, n).not.toContain("fator_correcao");
    }
  });

  it.each(PONTOS)("p%i: cargas lidas required (kN, 0–100, 2 casas); corrigidas opcionais", (i) => {
    for (const pen of ["254", "508"]) {
      const lida = campoDe(`cbr_carga_p${i}_${pen}`);
      expect(lida?.required).toBe(true);
      expect(lida?.min).toBe(0);
      expect(lida?.max).toBe(100);
      expect(lida?.decimals).toBe(2);
      expect(lida?.label).toMatch(/\(kN\)$/);
      const corr = campoDe(`cbr_carga_corr_p${i}_${pen}`);
      expect(corr?.tipo).toBe("number");
      expect(corr?.required).toBeFalsy();
      expect(corr?.label).toContain("Carga corrigida");
      expect(corr?.label).toMatch(/\(kN\)$/);
      expect(corr?.tooltip).toContain("DNIT 172/2016-ME §7.3");
      expect(corr?.tooltip).toContain("Anexo B");
      expect(corr?.tooltip).toContain("vazio = usar a carga lida");
      expect((corr?.tooltip ?? "").length).toBeLessThanOrEqual(120);
    }
  });

  it.each(PONTOS)("p%i: leituras de expansão required (mm, 2 casas); massa pós-imersão opcional", (i) => {
    for (const n of [`exp_leitura_inicial_p${i}`, `exp_leitura_final_p${i}`]) {
      expect(campoDe(n)?.required, n).toBe(true);
      expect(campoDe(n)?.decimals, n).toBe(2);
      expect(campoDe(n)?.label, n).toContain("(mm)");
    }
    const massa = campoDe(`cbr_massa_umida_p${i}`);
    expect(massa?.required).toBeFalsy();
    expect(massa?.label).toContain("(g)");
  });

  it("camada: select required, sem default, 5 camadas, tooltip aponta o limite_aceite", () => {
    const camada = FE02_COMPACTACAO_ISC_CBR.atributos.find((c) => c.name === "camada");
    expect(camada?.tipo).toBe("select");
    expect(camada?.label).toBe("Camada");
    expect(camada?.required).toBe(true);
    expect(camada?.default).toBeUndefined();
    expect(camada?.options).toEqual([
      { value: "aterro_corpo", label: "Aterro — corpo" },
      { value: "aterro_camada_final", label: "Aterro — camada final" },
      { value: "reforco", label: "Reforço do subleito" },
      { value: "sub_base", label: "Sub-base" },
      { value: "base", label: "Base" },
    ]);
    expect(camada?.tooltip).toContain("isc_expansao");
    expect((camada?.tooltip ?? "").length).toBeLessThanOrEqual(120);
    for (const aba of FE02_COMPACTACAO_ISC_CBR.abas ?? []) expect(aba.campos, aba.id).toContain("camada");
  });
});

describe("FE02 — T-187 aba 2: ISC por ponto e correção de zero (DNIT 172/2016-ME §7.3)", () => {
  it.each(PONTOS)("p%i: cbr_254 = carga/padrão × 100; final = maior das penetrações", (i) => {
    const r = calc(comCurva());
    const k = i - 1;
    expect(r[`cbr_p${i}_254`]).toBeCloseTo(ISC_CURVA[k], 6);
    expect(r[`cbr_p${i}_508`]).toBeCloseTo(0.9 * ISC_CURVA[k], 6);
    expect(r[`cbr_p${i}_final`]).toBeCloseTo(ISC_CURVA[k], 6);
  });

  it("final adota 5,08 mm quando é a maior (curva irregular)", () => {
    const r = calc(comCurva({ cbr_carga_p2_508: 0.7 * PADRAO_508 }));
    expect(r.cbr_p2_508).toBeCloseTo(70, 6);
    expect(r.cbr_p2_final).toBeCloseTo(70, 6);
  });

  it("carga corrigida preenchida em p3 (maior) substitui a lida e move cbr_p3_final e isc_final", () => {
    const r = calc(comCurva({ cbr_carga_corr_p3_254: 0.7 * PADRAO_254 }));
    expect(r.cbr_p3_254).toBeCloseTo(70, 6);
    expect(r.cbr_p3_final).toBeCloseTo(70, 6);
    expect(r.isc_final).toBeCloseTo(70, 6);
  });

  it("carga corrigida a 5,08 mm também substitui a lida", () => {
    const r = calc(comCurva({ cbr_carga_corr_p3_508: 0.8 * PADRAO_508 }));
    expect(r.cbr_p3_508).toBeCloseTo(80, 6);
    expect(r.cbr_p3_final).toBeCloseTo(80, 6);
  });

  it("carga corrigida vazia (null) ou 0 → vale a carga lida", () => {
    for (const corr of [null, 0]) {
      const r = calc(comCurva({ cbr_carga_corr_p3_254: corr }));
      expect(r.cbr_p3_254, String(corr)).toBeCloseTo(60, 6);
    }
  });

  it("sem a carga lida o ISC do ponto é null", () => {
    const r = calc(comCurva({ cbr_carga_p1_254: null, cbr_carga_p1_508: null }));
    expect(r.cbr_p1_254).toBeNull();
    expect(r.cbr_p1_final).toBeNull();
  });
});

describe("FE02 — T-187 aba 2: ISC e expansão finais pela curva (DNIT 172/2016-ME §8.2; Ruling R3-1)", () => {
  it("curva da fixture: umidades 8/10/12/14/16 % e ótima em p3 (w 12 %)", () => {
    const r = calc(comCurva());
    PONTOS.forEach((i, k) => expect(r[`comp_umidade_p${i}`]).toBeCloseTo(W_CURVA[k], 6));
    expect(r.comp_ponto_otimo_idx).toBe(3);
    expect(r.comp_umidade_otima).toBeCloseTo(12, 6);
  });

  it("isc_final = ordenada da curva ISC × w na umidade ótima = 60", () => {
    expect(calc(comCurva()).isc_final).toBeCloseTo(60, 6);
  });

  it("isc_expansao_final = ordenada da curva expansão × w na ótima = 0,8 %", () => {
    expect(calc(comCurva()).isc_expansao_final).toBeCloseTo(0.8, 6);
  });

  it("ótima em p4 → isc_final e isc_expansao_final acompanham o pico", () => {
    const r = calc({ ...comCurva(), ...curvaProctor([1.7, 1.8, 1.85, 1.9, 1.75]) });
    expect(r.comp_ponto_otimo_idx).toBe(4);
    expect(r.isc_final).toBeCloseTo(50, 6);
    expect(r.isc_expansao_final).toBeCloseTo(0.6, 6);
  });

  it("sem a curva de compactação → isc_final e isc_expansao_final null", () => {
    const v = comCurva();
    for (const i of PONTOS) v[`comp_massa_compactada_p${i}`] = null;
    const r = calc(v);
    expect(r.isc_final).toBeNull();
    expect(r.isc_expansao_final).toBeNull();
  });

  it("interp sobre os 5 pontos (umidade × ISC/expansão), citando §8.2 e o Ruling R3-1", () => {
    const isc = formulaDe("isc_final");
    expect(isc?.formula_expr).toContain(
      "interp(comp_umidade_otima, " +
        PONTOS.map((i) => `comp_umidade_p${i}, cbr_p${i}_final`).join(", ") +
        ")",
    );
    expect(isc?.norma).toContain("DNIT 172/2016-ME §8.2");
    const exp = formulaDe("isc_expansao_final");
    expect(exp?.formula_expr).toContain(
      "interp(comp_umidade_otima, " +
        PONTOS.map((i) => `comp_umidade_p${i}, exp_p${i}_pct`).join(", ") +
        ")",
    );
    expect(exp?.nota).toContain("R3-1");
  });

  it.each(PONTOS)("p%i: expansão = (final − inicial)/altura × 100 (DNIT 172/2016-ME §7.2)", (i) => {
    const r = calc(comCurva());
    const pct = EXP_CURVA[i - 1];
    expect(r[`exp_p${i}_delta_mm`]).toBeCloseTo((pct / 100) * 114.3, 6);
    expect(r[`exp_p${i}_pct`]).toBeCloseTo(pct, 6);
  });

  it("sem leitura final a expansão do ponto é null", () => {
    const r = calc(comCurva({ exp_leitura_final_p2: null }));
    expect(r.exp_p2_delta_mm).toBeNull();
    expect(r.exp_p2_pct).toBeNull();
  });

  it("densidade pós-imersão por ponto (indicador interno) e média", () => {
    const r = calc(comCurva({ cbr_massa_umida_p1: 4587, cbr_massa_umida_p2: 4170 }));
    expect(r.isc_densidade_imersao_p1).toBeCloseTo(2.2, 3);
    expect(r.isc_densidade_imersao_p2).toBeCloseTo(2.0, 3);
    expect(r.isc_densidade_imersao_p3).toBeNull();
    expect(r.isc_densidade_imersao_media).toBeCloseTo(2.1, 3);
  });
});

describe("FE02 — T-187 aba 2: estatísticas sobre p1..p5", () => {
  it("ISC: max 60, min 30, amplitude 30, desvio-padrão amostral", () => {
    const r = calc(comCurva());
    expect(r.isc_cbr_max).toBeCloseTo(60, 6);
    expect(r.isc_cbr_min).toBeCloseTo(30, 6);
    expect(r.isc_cbr_range).toBeCloseTo(30, 6);
    const m = ISC_CURVA.reduce((a, b) => a + b, 0) / 5;
    const s = Math.sqrt(ISC_CURVA.reduce((a, b) => a + (b - m) ** 2, 0) / 4);
    expect(r.isc_cbr_stddev).toBeCloseTo(s, 6);
  });

  it("expansão: max 2,0, min 0,4, amplitude 1,6", () => {
    const r = calc(comCurva());
    expect(r.isc_expansao_max).toBeCloseTo(2.0, 6);
    expect(r.isc_expansao_min).toBeCloseTo(0.4, 6);
    expect(r.isc_expansao_range).toBeCloseTo(1.6, 6);
  });

  it("outputs da média de 3 CPs saíram (isc_final os substitui)", () => {
    const outputs = FE02_COMPACTACAO_ISC_CBR.formulas.map((f) => f.output);
    for (const o of [
      "isc_cbr_media", "isc_expansao_media", "isc_variacao_densidade",
      "isc_razao_cbr_densidade", "isc_cbr_soporte_medio", "isc_cbr_desvio_pct",
    ]) {
      expect(outputs, o).not.toContain(o);
    }
  });
});

describe("FE02 — T-187 aba 2: status por camada (limite_aceite isc_expansao)", () => {
  it("sub_base com lim_isc_sub_base_min 20 → isc_cbr_status_contrato 1", () => {
    const r = calc(comCurva({ camada: "sub_base", lim_isc_sub_base_min: 20 }));
    expect(r.isc_cbr_status_contrato).toBe(1);
  });

  it("base com lim_isc_base_min 80 → 0 (ISC 60)", () => {
    const r = calc(comCurva({ camada: "base", lim_isc_base_min: 80 }));
    expect(r.isc_cbr_status_contrato).toBe(0);
  });

  it("ISC final igual ao limite → 1 (≥ inclusive)", () => {
    const r = calc(comCurva({ camada: "base", lim_isc_base_min: 60 }));
    expect(r.isc_cbr_status_contrato).toBe(1);
  });

  it("sem camada → status null (nunca finge aprovação)", () => {
    const r = calc(comCurva({ ...LIMITES_TODAS_CAMADAS }));
    expect(r.isc_cbr_status_contrato).toBeNull();
    expect(r.isc_expansao_status).toBeNull();
    for (const i of PONTOS) expect(r[`exp_p${i}_status`]).toBeNull();
  });

  it("sem lim_* da camada → status null", () => {
    const r = calc(comCurva({ camada: "sub_base" }));
    expect(r.isc_cbr_status_contrato).toBeNull();
    expect(r.isc_expansao_status).toBeNull();
    expect(r.exp_p3_status).toBeNull();
  });

  it("expansão final 0,8 % com lim_exp_sub_base_max 1 → 1; por ponto, p1 (2,0 %) → 0 e p3 → 1", () => {
    const r = calc(comCurva({ camada: "sub_base", lim_exp_sub_base_max: 1 }));
    expect(r.isc_expansao_status).toBe(1);
    expect(r.exp_p1_status).toBe(0);
    expect(r.exp_p2_status).toBe(0);
    expect(r.exp_p3_status).toBe(1);
    expect(r.exp_p5_status).toBe(1);
  });

  it("expansão final acima do limite → 0", () => {
    const r = calc(comCurva({ camada: "base", lim_exp_base_max: 0.5 }));
    expect(r.isc_expansao_status).toBe(0);
  });

  it.each(["aterro_corpo", "aterro_camada_final", "reforco", "sub_base", "base"])(
    "camada %s lê só as próprias chaves lim_isc_/lim_exp_",
    (camada) => {
      const proprias = { [`lim_isc_${camada}_min`]: 50, [`lim_exp_${camada}_max`]: 1 };
      const r = calc(comCurva({ camada, ...proprias }));
      expect(r.isc_cbr_status_contrato).toBe(1);
      expect(r.isc_expansao_status).toBe(1);
      const outras = Object.fromEntries(
        Object.entries(LIMITES_TODAS_CAMADAS).filter(
          ([k]) => k !== `lim_isc_${camada}_min` && k !== `lim_exp_${camada}_max`,
        ),
      );
      const semProprias = calc(comCurva({ camada, ...outras }));
      expect(semProprias.isc_cbr_status_contrato).toBeNull();
      expect(semProprias.isc_expansao_status).toBeNull();
    },
  );

  it("os literais 60 % / 2,0 % saíram; notas registram a correção", () => {
    for (const id of ["isc_cbr_status_contrato", "isc_expansao_status", ...PONTOS.map((i) => `exp_p${i}_status`)]) {
      const f = formulaDe(id);
      expect(f?.formula_expr, id).not.toMatch(/>= 60|<= 2\.0/);
      expect(f?.formula_expr, id).toContain("camada ==");
      expect(f?.nota, id).toContain("Corrigido em 2026-10 (T-187) — antes:");
    }
    expect(formulaDe("isc_cbr_status_contrato")?.formula_expr).toContain("isc_final >= lim_isc_base_min");
    expect(formulaDe("isc_expansao_status")?.formula_expr).toContain(
      "isc_expansao_final <= lim_exp_aterro_corpo_max",
    );
    expect(formulaDe("exp_p4_status")?.formula_expr).toContain("exp_p4_pct <= lim_exp_reforco_max");
  });
});

describe("FE02 — T-187 aba 2: classificação e validação global", () => {
  it("isc_cbr_classificacao lê isc_final (60 → 2)", () => {
    expect(formulaDe("isc_cbr_classificacao")?.formula_expr).toContain("isc_final");
    expect(calc(comCurva()).isc_cbr_classificacao).toBe(2);
  });

  it("isc_valida_global = 1 com curva com pico, ISC > 0 e expansão em [0, 10]", () => {
    expect(calc(comCurva()).isc_valida_global).toBe(1);
  });

  it("isc_valida_global = 0 quando a curva não tem pico (máximo em p1)", () => {
    const r = calc({ ...comCurva(), ...curvaProctor([1.9, 1.85, 1.8, 1.75, 1.7]) });
    expect(r.comp_curva_com_pico).toBe(0);
    expect(r.isc_valida_global).toBe(0);
  });

  it("isc_valida_global = 0 quando o ISC final é 0", () => {
    expect(calc(comCurva({}, [0, 0, 0, 0, 0])).isc_valida_global).toBe(0);
  });

  it("isc_valida_global = 0 quando a expansão final passa de 10 %", () => {
    expect(calc(comCurva({}, ISC_CURVA, [12, 12, 12, 12, 12])).isc_valida_global).toBe(0);
  });
});

describe("FE02 — revisão final T-187: ISC/expansão finais exigem o ensaio do ponto ótimo", () => {
  const STATUS_7 = [
    "isc_cbr_status_contrato",
    "isc_expansao_status",
    ...PONTOS.map((i) => `exp_p${i}_status`),
  ];

  it("ótima em p3 sem cargas em p3 → isc_final null (não interpola dos vizinhos), status e validação não aprovam", () => {
    const r = calc(
      comCurva({ camada: "base", ...LIMITES_TODAS_CAMADAS, cbr_carga_p3_254: null, cbr_carga_p3_508: null }),
    );
    expect(r.comp_ponto_otimo_idx).toBe(3);
    expect(r.cbr_p3_final).toBeNull();
    expect(r.isc_final).toBeNull();
    expect(r.isc_cbr_status_contrato).toBeNull();
    expect(r.isc_valida_global).not.toBe(1);
  });

  it("ótima em p3 sem leituras de expansão em p3 → isc_expansao_final null e status de expansão null", () => {
    const r = calc(
      comCurva({
        camada: "sub_base",
        ...LIMITES_TODAS_CAMADAS,
        exp_leitura_inicial_p3: null,
        exp_leitura_final_p3: null,
      }),
    );
    expect(r.exp_p3_pct).toBeNull();
    expect(r.isc_expansao_final).toBeNull();
    expect(r.isc_expansao_status).toBeNull();
    expect(r.isc_valida_global).not.toBe(1);
  });

  it("ótima com cargas mas vizinho sem ensaio → ainda calcula (a ordenada é a do próprio ponto)", () => {
    const r = calc(
      comCurva({ camada: "sub_base", ...LIMITES_TODAS_CAMADAS, cbr_carga_p2_254: null, cbr_carga_p2_508: null }),
    );
    expect(r.cbr_p2_final).toBeNull();
    expect(r.isc_final).toBeCloseTo(60, 6);
    expect(r.isc_cbr_status_contrato).toBe(1);
  });

  it("ótima em p4 sem cargas em p4 → isc_final null", () => {
    const r = calc({
      ...comCurva({ cbr_carga_p4_254: null, cbr_carga_p4_508: null }),
      ...curvaProctor([1.7, 1.8, 1.85, 1.9, 1.75]),
    });
    expect(r.comp_ponto_otimo_idx).toBe(4);
    expect(r.isc_final).toBeNull();
  });

  it("camada desconhecida (\"xyz\") com todos os lim_* → os 7 status null", () => {
    const r = calc(comCurva({ camada: "xyz", ...LIMITES_TODAS_CAMADAS }));
    for (const id of STATUS_7) expect(r[id], id).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// LOOKUP via getSpec / FICHA_CATALOG
// ----------------------------------------------------------------------------

describe("FE02 — lookup via getSpec / FICHA_CATALOG", () => {
  it("FICHA_CATALOG tem FE02 registrado", () => {
    expect(FICHA_CATALOG.FE02).toBe(FE02_COMPACTACAO_ISC_CBR);
  });

  it("getSpec('FE02') retorna a spec", () => {
    expect(getSpec("FE02")).toBe(FE02_COMPACTACAO_ISC_CBR);
  });

  it("getSpec case-insensitive: 'fe02', 'Fe02' resolvem", () => {
    expect(getSpec("fe02")).toBe(FE02_COMPACTACAO_ISC_CBR);
    expect(getSpec("Fe02")).toBe(FE02_COMPACTACAO_ISC_CBR);
  });

  it("isCatalogedDeep('FE02') = true", () => {
    expect(isCatalogedDeep("FE02")).toBe(true);
    expect(isCatalogedDeep("FE999")).toBe(false);
  });

  it("listFeCodes() inclui 'FE02' e 'FE17'", () => {
    const codes = listFeCodes();
    expect(codes).toContain("FE02");
    expect(codes).toContain("FE17");
  });
});

// ----------------------------------------------------------------------------
// VALIDAR
// ----------------------------------------------------------------------------

describe("FE02 — validar(spec, valores)", () => {
  it("retorna Array", () => {
    const result = validar(FE02_COMPACTACAO_ISC_CBR as FichaSpec, {
      procedencia: "Jazida X",
      profundidade_m: 2.5,
    });
    expect(Array.isArray(result)).toBe(true);
  });

  it("aceita fixture nominal sem erro fatal", () => {
    const result = validar(FE02_COMPACTACAO_ISC_CBR as FichaSpec, nominal);
    expect(Array.isArray(result)).toBe(true);
  });

  it("campos requeridos (procedencia, furo) são validados", () => {
    const result = validar(FE02_COMPACTACAO_ISC_CBR as FichaSpec, {
      procedencia: "",
      furo: "",
    });
    expect(Array.isArray(result)).toBe(true);
  });
});

// ----------------------------------------------------------------------------
// INTEGRAÇÃO — chain comp→isc completo
// ----------------------------------------------------------------------------

describe("FE02 — integração chain Aba 1 → Aba 2", () => {
  it("calcular() processa as 86 fórmulas sem erro em fixture nominal", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    // Sanity: todos os 86 outputs presentes (não undefined)
    const outputs = FE02_COMPACTACAO_ISC_CBR.formulas.map((f) => f.output);
    for (const key of outputs) {
      expect(r).toHaveProperty(key);
    }
  });

  it("cross-aba: comp_umidade_otima (aba 1) escolhe o ponto lido por isc_final (aba 2)", () => {
    // ISC 30/45/60/50/40 nos pontos; pico de ρs em P3 → isc_final 60. Só a
    // aba 1 muda (P4 passa a ter a maior ρs) → isc_final passa a 50.
    const v = { ...nominal, ...cbrPorPonto([30, 45, 60, 50, 40]) };
    const r1 = calcular(FE02_COMPACTACAO_ISC_CBR, v);
    const r2 = calcular(FE02_COMPACTACAO_ISC_CBR, { ...v, comp_massa_compactada_p4: 1.9 * 1.165 * V });
    expect(r1.comp_ponto_otimo_idx).toBe(3);
    expect(r1.isc_final).toBeCloseTo(60, 6);
    expect(r2.comp_ponto_otimo_idx).toBe(4);
    expect(r2.isc_final).toBeCloseTo(50, 6);
  });

  it("quando todos inputs Aba 1 são null, stats Aba 1 também são null", () => {
    const vazio: Record<string, any> = {
      ...nominalCBR,
      ...nominalExpansao,
    };
    for (let i = 1; i <= 5; i++) {
      vazio[`comp_solo_umido_p${i}`] = null;
      vazio[`comp_massa_compactada_p${i}`] = null;
      vazio[`comp_solo_seco_p${i}`] = null;
    }
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, vazio);
    expect(r.comp_agua_p1).toBeNull();
    expect(r.comp_umidade_media).toBeNull();
    expect(r.comp_densidade_otima).toBeNull();
    // isc_final consome comp_umidade_otima null → null
    expect(r.isc_final).toBeNull();
  });

  it("quando todos inputs Aba 2 CBR são null, ISC CBR stats são null", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, {
      ...nominalProctor,
      ...nominalExpansao,
      ...Object.fromEntries(PONTOS.flatMap((i) => [
        [`cbr_carga_p${i}_254`, null],
        [`cbr_carga_p${i}_508`, null],
      ])),
    });
    expect(r.cbr_p1_final).toBeNull();
    expect(r.isc_final).toBeNull();
    expect(r.isc_cbr_max).toBeNull();
    expect(r.isc_cbr_classificacao).toBeNull();
  });

  it("fixture nominal completa: classificações e status coerentes", () => {
    const r = calcular(FE02_COMPACTACAO_ISC_CBR, nominal);
    // ISC 100 % e expansão 0,7 % em sub-base (≥ 20 %, ≤ 1 %) → tudo 1
    expect(r.isc_cbr_classificacao).toBe(1);
    expect(r.isc_cbr_status_contrato).toBe(1);
    expect(r.isc_expansao_status).toBe(1);
    expect(r.isc_valida_global).toBe(1);
    expect(r.comp_valida_curva).toBe(1);
    expect(r.comp_status_otima).toBe(1);
  });
});

// ----------------------------------------------------------------------------
// T-40.B Phase 2b — abas + outputs_principais
// ----------------------------------------------------------------------------

describe("FE02 — abas (T-40.B Phase 2b)", () => {
  it("declara 2 abas (compactacao + isc_cbr_expansao)", () => {
    expect(FE02_COMPACTACAO_ISC_CBR.abas).toBeDefined();
    expect(FE02_COMPACTACAO_ISC_CBR.abas?.length).toBe(2);
  });

  it("ids das abas são únicos", () => {
    const ids = FE02_COMPACTACAO_ISC_CBR.abas?.map((a) => a.id) ?? [];
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  it("labels das abas são pt-BR canônicos", () => {
    const abas = FE02_COMPACTACAO_ISC_CBR.abas ?? [];
    expect(abas[0]?.id).toBe("compactacao");
    expect(abas[0]?.label).toBe("Compactação");
    expect(abas[1]?.id).toBe("isc_cbr_expansao");
    expect(abas[1]?.label).toBe("ISC/CBR/Expansão");
  });

  it("todos os campos (atributos + resultado_bruto) estão cobertos por alguma aba", () => {
    const spec = FE02_COMPACTACAO_ISC_CBR;
    const allCampoNames = new Set<string>([
      ...spec.atributos.map((c) => c.name),
      ...spec.resultado_bruto.map((c) => c.name),
    ]);
    const abasCampos = new Set<string>();
    for (const aba of spec.abas ?? []) {
      for (const campo of aba.campos) {
        abasCampos.add(campo);
      }
    }
    for (const name of allCampoNames) {
      expect(
        abasCampos.has(name),
        `Campo "${name}" não está em nenhuma aba`
      ).toBe(true);
    }
  });

  it("campos de identificação comuns aparecem em ambas as abas (modelo Excel)", () => {
    const abas = FE02_COMPACTACAO_ISC_CBR.abas ?? [];
    const intersecao = abas[0]?.campos.filter((c) => abas[1]?.campos.includes(c)) ?? [];
    // procedencia + furo + profundidade_m + material + pct_retido_4 devem estar em ambas
    expect(intersecao).toContain("procedencia");
    expect(intersecao).toContain("furo");
    expect(intersecao).toContain("profundidade_m");
    expect(intersecao).toContain("material");
    expect(intersecao).toContain("pct_retido_4");
    expect(intersecao).toContain("camada");
  });

  it("aba 2 lista os campos e outputs p1..p5 e nenhum campo fora do catálogo", () => {
    const spec = FE02_COMPACTACAO_ISC_CBR;
    const aba2 = spec.abas?.[1]?.campos ?? [];
    for (const i of PONTOS) {
      for (const n of [
        `cbr_carga_p${i}_254`, `cbr_carga_p${i}_508`,
        `cbr_carga_corr_p${i}_254`, `cbr_carga_corr_p${i}_508`,
        `cbr_massa_umida_p${i}`, `exp_leitura_inicial_p${i}`, `exp_leitura_final_p${i}`,
        `cbr_p${i}_254`, `cbr_p${i}_508`, `cbr_p${i}_final`,
        `exp_p${i}_delta_mm`, `exp_p${i}_pct`, `exp_p${i}_status`,
        `isc_densidade_imersao_p${i}`,
      ]) expect(aba2, n).toContain(n);
    }
    for (const n of ["isc_final", "isc_expansao_final", "isc_cbr_status_contrato", "isc_expansao_status"]) {
      expect(aba2).toContain(n);
    }
    const conhecidos = new Set([
      ...spec.atributos.map((c) => c.name),
      ...spec.resultado_bruto.map((c) => c.name),
      ...spec.formulas.map((f) => f.output),
    ]);
    for (const aba of spec.abas ?? []) {
      for (const c of aba.campos) expect(conhecidos.has(c), `${aba.id}: ${c}`).toBe(true);
    }
  });
});

describe("FE02 — outputs_principais (T-40.B Phase 2b)", () => {
  it("declara outputs_principais não vazio", () => {
    expect(FE02_COMPACTACAO_ISC_CBR.outputs_principais).toBeDefined();
    expect(FE02_COMPACTACAO_ISC_CBR.outputs_principais?.length).toBeGreaterThan(0);
  });

  it("todos outputs_principais fazem referência a formulas existentes OU campos", () => {
    const spec = FE02_COMPACTACAO_ISC_CBR;
    const formulaOutputs = new Set(spec.formulas.map((f) => f.output));
    const campoNames = new Set([
      ...spec.atributos.map((c) => c.name),
      ...spec.resultado_bruto.map((c) => c.name),
    ]);
    for (const out of spec.outputs_principais ?? []) {
      const exists = formulaOutputs.has(out) || campoNames.has(out);
      expect(
        exists,
        `outputs_principais "${out}" não é formula_output nem campo declarado`
      ).toBe(true);
    }
  });

  it("T-187: ótimo da curva, ISC/expansão finais e status por camada", () => {
    expect(FE02_COMPACTACAO_ISC_CBR.outputs_principais).toEqual([
      "comp_densidade_otima",
      "comp_umidade_otima",
      "comp_curva_com_pico",
      "isc_final",
      "isc_expansao_final",
      "isc_cbr_status_contrato",
      "isc_expansao_status",
    ]);
  });

  it("inclui outputs da aba Compactação (cross-aba — sidebar mostra ambos)", () => {
    const outputs = FE02_COMPACTACAO_ISC_CBR.outputs_principais ?? [];
    expect(outputs).toContain("comp_densidade_otima");
    expect(outputs).toContain("comp_umidade_otima");
  });
});

// ----------------------------------------------------------------------------
// T-182 G1 — citações normativas vigentes (DNIT 164/2013-ME e 172/2016-ME)
// ----------------------------------------------------------------------------
//
// DNIT 164/2013-ME trata só da compactação; ISC e expansão são da DNIT
// 172/2016-ME (§1 de cada norma). AASHTO T99/T193 ficam em `nota`;
// estatística, plausibilidade e limiares próprios são rotulados como não
// normativos.

describe("FE02 — T-182 G1: cada fórmula cita a norma que a define", () => {
  const INTERNO = "indicador interno (não normativo)";
  const ESTAT = "estatística descritiva (não normativa)";

  const esperado: Record<string, string> = {};
  for (const i of PONTOS) {
    esperado[`comp_agua_p${i}`] = "DNIT 164/2013-ME §7.1";
    esperado[`comp_umidade_p${i}`] = "DNIT 164/2013-ME §7.1";
    esperado[`comp_densidade_umida_p${i}`] = "DNIT 164/2013-ME §7.2 a)";
    esperado[`comp_densidade_seca_p${i}`] = "DNIT 164/2013-ME §7.2 b)";
  }
  for (const id of [
    "comp_umidade_media", "comp_umidade_min", "comp_umidade_max",
    "comp_umidade_stddev", "comp_umidade_range",
    "comp_densidade_seca_media", "comp_densidade_seca_min",
    "comp_densidade_seca_max", "comp_densidade_seca_range",
    "comp_densidade_seca_stddev", "comp_delta_densidade_otima",
    "isc_cbr_max", "isc_cbr_min", "isc_cbr_range", "isc_cbr_stddev",
    "isc_expansao_max", "isc_expansao_min", "isc_expansao_range",
  ]) esperado[id] = ESTAT;
  for (const id of [
    "comp_ponto_otimo_idx", "comp_valida_curva", "comp_status_otima",
    "isc_densidade_imersao_media", "isc_valida_global",
  ]) esperado[id] = INTERNO;
  const LIMITE_CAMADA = "limite por camada (limite_aceite isc_expansao, política do cliente)";
  for (const i of PONTOS) {
    esperado[`cbr_p${i}_254`] = "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B";
    esperado[`cbr_p${i}_508`] = "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B";
    esperado[`cbr_p${i}_final`] = "DNIT 172/2016-ME §7.3";
    esperado[`exp_p${i}_delta_mm`] = "DNIT 172/2016-ME §7.2 · Tabela 2";
    esperado[`exp_p${i}_pct`] = "DNIT 172/2016-ME §7.2";
    esperado[`exp_p${i}_status`] = `DNIT 172/2016-ME §7.2 · ${LIMITE_CAMADA}`;
    esperado[`isc_densidade_imersao_p${i}`] = INTERNO;
  }
  esperado.isc_final =
    "DNIT 172/2016-ME §8.2 (ordenada da curva ISC × umidade de moldagem na umidade ótima)";
  esperado.isc_expansao_final =
    "DNIT 172/2016-ME §7.2 e §8.2 (ordenada da curva expansão × umidade na umidade ótima — Ruling R3-1)";
  esperado.isc_cbr_status_contrato = `DNIT 172/2016-ME §8.2 · ${LIMITE_CAMADA}`;
  esperado.isc_expansao_status = `DNIT 172/2016-ME §7.2 · ${LIMITE_CAMADA}`;

  const byId = (id: string) =>
    FE02_COMPACTACAO_ISC_CBR.formulas.find((f) => f.id === id);

  it.each(Object.entries(esperado))("%s → norma %s", (id, norma) => {
    expect(byId(id)?.norma).toBe(norma);
  });

  it("curva de compactação e ISC/classificação mantêm a citação anterior", () => {
    expect(byId("comp_densidade_otima")?.norma).toBe(
      "DNIT 164/2013-ME §8.2 · DNIT 172/2016-ME §8.1",
    );
    expect(byId("comp_umidade_otima")?.norma).toBe(
      "DNIT 164/2013-ME §8.3 · DNIT 172/2016-ME §8.1",
    );
    expect(byId("isc_cbr_classificacao")?.norma).toBe(INTERNO);
  });

  it("nenhuma fórmula tem norma sem ano, AASHTO, 'sanity check' ou 'estatística' solto", () => {
    for (const f of FE02_COMPACTACAO_ISC_CBR.formulas) {
      expect(f.norma, f.id).not.toMatch(/AASHTO|sanity|Ecovias/i);
      expect(f.norma, f.id).not.toBe("estatística");
      for (const m of (f.norma ?? "").matchAll(/DNIT \d+(\/\d{4}-ME)?/g)) {
        expect(m[0], f.id).toMatch(/\/\d{4}-ME$/);
      }
    }
  });

  it("DNIT 164 não é citada como norma de ISC nem de expansão", () => {
    const ids = FE02_COMPACTACAO_ISC_CBR.formulas
      .filter((f) => /^(cbr_|exp_|isc_)/.test(f.id))
      .filter((f) => f.id !== "isc_cbr_classificacao");
    for (const f of ids) {
      expect(f.norma, f.id).not.toContain("DNIT 164");
    }
  });

  it("descricao_brief separa compactação (DNIT 164) de ISC e expansão (DNIT 172)", () => {
    const d = FE02_COMPACTACAO_ISC_CBR.descricao_brief;
    expect(d).toContain("DNIT 164/2013-ME");
    expect(d).toContain("DNIT 172/2016-ME");
    expect(d).toContain("§8.2");
  });

  it("a spec não menciona nome de empresa de terceiros ('Ecovias')", () => {
    expect(JSON.stringify(FE02_COMPACTACAO_ISC_CBR)).not.toMatch(/Ecovias/i);
  });

  it("AASHTO T99/T193 vira 'equivalente, mantida como referência' na nota", () => {
    expect(byId("comp_densidade_seca_p1")?.nota).toContain(
      "Equivalente AASHTO T99, mantida como referência.",
    );
    expect(byId("cbr_p1_254")?.nota).toContain(
      "Equivalente AASHTO T193, mantida como referência.",
    );
    expect(byId("cbr_p5_final")?.nota).toContain("DNIT 172/2016-ME §7.3");
  });

  it("nenhum 'Pendente T-187' sobra na FE02 (correção de zero e limite por camada entregues)", () => {
    expect(JSON.stringify(FE02_COMPACTACAO_ISC_CBR)).not.toMatch(/pendente T-187/i);
  });

  it("cbr_p*_254/508 descrevem a carga-padrão pela Tabela 3 da DNIT 172/2016-ME", () => {
    const padrao = (id: string, campo: string) =>
      byId(id)?.vars.find((v) => v.campo === campo)?.descricao;
    expect(padrao("cbr_p2_254", "cbr_carga_padrao_254")).toBe(
      "Carga-padrão a 2,54 mm (DNIT 172/2016-ME Tab. 3) (kN)",
    );
    expect(padrao("cbr_p2_508", "cbr_carga_padrao_508")).toBe(
      "Carga-padrão a 5,08 mm (DNIT 172/2016-ME Tab. 3) (kN)",
    );
  });

  it("tooltips de campo citam as normas vigentes (energia, estufa, pistão, correção)", () => {
    const campos = [
      ...FE02_COMPACTACAO_ISC_CBR.atributos,
      ...FE02_COMPACTACAO_ISC_CBR.resultado_bruto,
    ];
    const tip = (name: string) => campos.find((c) => c.name === name)?.tooltip ?? "";
    expect(tip("energia")).toContain("DNIT 172/2016-ME §6.1.1");
    expect(tip("pct_retido_4")).toContain("DNIT 164/2013-ME §4.2");
    for (const i of PONTOS) expect(tip(`comp_solo_seco_p${i}`)).toContain("110 °C");
    for (const i of PONTOS) {
      expect(tip(`cbr_carga_corr_p${i}_254`)).toContain("Anexo B");
      expect(tip(`cbr_massa_umida_p${i}`)).toContain("15 min de escorrimento");
      expect(tip(`cbr_carga_p${i}_254`)).toContain("1,27 mm/min");
      expect(tip(`cbr_carga_p${i}_508`)).toContain("Tab. 1");
    }
  });
});

describe("FE02 — T-187: entradas opcionais não bloqueiam o salvamento (passe visual)", () => {
  const OPCIONAIS = [1, 2, 3, 4, 5].flatMap((i) => [
    `comp_capsula2_umido_p${i}`,
    `comp_capsula2_seco_p${i}`,
    `cbr_carga_corr_p${i}_254`,
    `cbr_carga_corr_p${i}_508`,
    `cbr_massa_umida_p${i}`,
  ]);

  it("cápsula 2, carga corrigida e massa pós-imersão têm required: false", () => {
    for (const nome of OPCIONAIS) {
      const campo = FE02_COMPACTACAO_ISC_CBR.resultado_bruto.find((c) => c.name === nome);
      expect(campo, nome).toBeDefined();
      expect(campo!.required, nome).toBe(false);
    }
  });

  it("o schema zod aceita esses campos vazios (sem eles, `required` omitido = obrigatório)", () => {
    const schema = buildZodSchema(FE02_COMPACTACAO_ISC_CBR);
    const shape = schema.shape as Record<string, { isOptional: () => boolean }>;
    for (const nome of OPCIONAIS) {
      expect(shape[nome].isOptional(), nome).toBe(true);
    }
  });
});
