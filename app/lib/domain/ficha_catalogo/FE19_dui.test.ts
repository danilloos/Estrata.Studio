/**
 * Testes da spec FE19 — Danos por Umidade Induzida (DNIT 180/2018-ME).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, titulo, norma, campos, 9 fórmulas)
 *   - Shape dos campos (tipos válidos)
 *   - 9 fórmulas × casos nominais e edge (null/missing, DUI abaixo/acima mínimo)
 *   - Integração com `calcular` (chain outputs → inputs)
 *   - Integração com `getSpec` (lookup)
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §3 (R9) e §12.
 * Norma: DNIT 180/2018-ME (equivalente AASHTO T283).
 */
import { describe, it, expect } from "vitest";
import { FE19_DUI } from "./FE19_dui";
import { calcular, validar, getSpec, buildFieldSchema } from "./_helpers";
import { FICHA_CATALOG } from "./index";
import type { FichaSpec } from "./_types";
import { avaliarNumero, limitesDe } from "./_faixas";

// ----------------------------------------------------------------------------
// Estrutura
// ----------------------------------------------------------------------------

describe("FE19 — estrutura da spec", () => {
  it("fe_code = 'FE19', familia = 'misturas_asfalticas'", () => {
    expect(FE19_DUI.fe_code).toBe("FE19");
    expect(FE19_DUI.familia).toBe("misturas_asfalticas");
  });

  it("titulo + norma + descricao não vazios", () => {
    expect(FE19_DUI.titulo.length).toBeGreaterThan(0);
    expect(FE19_DUI.norma_principal.length).toBeGreaterThan(0);
    expect(FE19_DUI.descricao_brief.length).toBeGreaterThan(0);
  });

  it("tem exatamente 51 fórmulas (T-187: 13 − 2 + 9 secos + 18 cond + 6 RT + 6 desvios + 1)", () => {
    expect(FE19_DUI.formulas).toHaveLength(51);
  });

  it("norma_principal cita a DNIT 180/2018-ME vigente (antes AASHTO T283)", () => {
    expect(FE19_DUI.norma_principal).toBe("DNIT 180/2018-ME");
  });

  it("regras_r inclui R9 (cross-ref spec §3)", () => {
    expect(FE19_DUI.regras_r).toContain("R9");
  });

  it("todos os outputs de fórmula são únicos", () => {
    const outputs = FE19_DUI.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("todas as fórmulas têm id + output + formula_expr + norma não-vazios", () => {
    for (const f of FE19_DUI.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.norma).toBeTruthy();
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("todos os campos têm name + label + tipo válidos", () => {
    const all = [...FE19_DUI.atributos, ...FE19_DUI.resultado_bruto];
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
});

// ----------------------------------------------------------------------------
// 9 fórmulas — casos nominais + edge
// ----------------------------------------------------------------------------

describe("FE19 — 9 fórmulas (execução real)", () => {
  // Setup nominal: 3 corpos de prova idênticos (grupo seco).
  // CBUQ típico: diâmetro 101.6mm, altura 63.5mm, massa seca 1200g,
  // SSD 1206g, imersa 691g → volume por deslocamento 515cm³ (absorção
  // volumétrica 1.165%), resistência seca 12kN, condicionada 10.5kN.
  // DUI = 87.5% (acima do mínimo contratual RRT > 0,75).
  const nominal = {
    diametro_cp: 101.6,
    massa_seca_cp_1: 1200,
    massa_seca_cp_2: 1200,
    massa_seca_cp_3: 1200,
    massa_imersa_cp_1: 691,
    massa_imersa_cp_2: 691,
    massa_imersa_cp_3: 691,
    massa_ssd_cp_1: 1206,
    massa_ssd_cp_2: 1206,
    massa_ssd_cp_3: 1206,
    altura_cp_1: 63.5,
    altura_cp_2: 63.5,
    altura_cp_3: 63.5,
    estabilidade_seca_1: 12,
    estabilidade_seca_2: 12,
    estabilidade_seca_3: 12,
    estabilidade_condicionada_1: 10.5,
    estabilidade_condicionada_2: 10.5,
    estabilidade_condicionada_3: 10.5,
  };

  // #1 — Volume médio por deslocamento (cm³)
  // V = (1206 - 691) = 515
  it("#1 volume_medio_cp_cm3 = 515 (deslocamento SSD-imersa)", () => {
    const r = calcular(FE19_DUI, nominal);
    expect(r.volume_medio_cp_cm3).toBeCloseTo(515, 1);
  });

  it("#1 propagates null when massa_ssd_cp_1 missing", () => {
    const r = calcular(FE19_DUI, { ...nominal, massa_ssd_cp_1: null });
    expect(r.volume_medio_cp_cm3).toBeNull();
  });

  // #2 — Densidade bruta seca média (g/cm³)
  // ρ = 1200 / 515 ≈ 2.3301
  it("#2 densidade_bruta_media_seca ≈ 2.3301", () => {
    const r = calcular(FE19_DUI, nominal);
    expect(r.densidade_bruta_media_seca).toBeCloseTo(2.3301, 3);
  });

  it("#2 propagates null when volume_medio_cp is null (chain)", () => {
    const r = calcular(FE19_DUI, { ...nominal, massa_imersa_cp_1: null });
    // volume_medio_cp é null → densidade também
    expect(r.volume_medio_cp_cm3).toBeNull();
    expect(r.densidade_bruta_media_seca).toBeNull();
  });

  // #3 — Absorção média volumétrica (%)
  // Abs = (1206-1200)/(1206-691) * 100 = 6/515 * 100 ≈ 1.165%
  it("#3 absorcao_media_pct ≈ 1.165 (volumétrica)", () => {
    const r = calcular(FE19_DUI, nominal);
    expect(r.absorcao_media_pct).toBeCloseTo(1.165, 3);
  });

  it("#3 absorcao_media_pct com SSD=1212 → 12/521*100 ≈ 2.303%", () => {
    const r = calcular(FE19_DUI, {
      ...nominal,
      massa_ssd_cp_1: 1212,
      massa_ssd_cp_2: 1212,
      massa_ssd_cp_3: 1212,
    });
    expect(r.absorcao_media_pct).toBeCloseTo(2.3033, 3);
  });

  it("#3 propagates null when massa_seca_cp_1 missing", () => {
    const r = calcular(FE19_DUI, { ...nominal, massa_seca_cp_1: null });
    expect(r.absorcao_media_pct).toBeNull();
  });

  // #4 — Resistência média seca (kN)
  it("#4 estabilidade_seca_media = 12.0", () => {
    const r = calcular(FE19_DUI, nominal);
    expect(r.estabilidade_seca_media).toBeCloseTo(12.0, 5);
  });

  it("#4 estabilidade_seca_media com réplicas diferentes: (11+12+13)/3 = 12", () => {
    const r = calcular(FE19_DUI, {
      ...nominal,
      estabilidade_seca_1: 11,
      estabilidade_seca_2: 12,
      estabilidade_seca_3: 13,
    });
    expect(r.estabilidade_seca_media).toBeCloseTo(12.0, 5);
  });

  // #5 — Resistência média condicionada (kN)
  it("#5 estabilidade_condicionada_media = 10.5", () => {
    const r = calcular(FE19_DUI, nominal);
    expect(r.estabilidade_condicionada_media).toBeCloseTo(10.5, 5);
  });

  // #6 — DUI (%) — R9 compulsório
  // DUI = (10.5/12) * 100 = 87.5%
  it("#6 dui_pct: (10.5/12)*100 = 87.5", () => {
    const r = calcular(FE19_DUI, nominal);
    expect(r.dui_pct).toBeCloseTo(87.5, 5);
  });

  it("#6 dui_pct retorna null quando estabilidade_seca_media é null", () => {
    const r = calcular(FE19_DUI, {
      ...nominal,
      estabilidade_seca_1: null,
      estabilidade_seca_2: null,
      estabilidade_seca_3: null,
    });
    expect(r.estabilidade_seca_media).toBeNull();
    expect(r.dui_pct).toBeNull();
  });

  // Edge case: estabilidade_seca = 0 → divisão por zero → null
  it("#6 dui_pct retorna null quando estabilidade_seca_media = 0", () => {
    const r = calcular(FE19_DUI, {
      ...nominal,
      estabilidade_seca_1: 0,
      estabilidade_seca_2: 0,
      estabilidade_seca_3: 0,
    });
    expect(r.estabilidade_seca_media).toBe(0);
    expect(r.dui_pct).toBeNull();
  });

  // #7 — Perda de resistência (%)
  // Perda = 100 - 87.5 = 12.5
  it("#7 perda_resistencia_pct = 12.5", () => {
    const r = calcular(FE19_DUI, nominal);
    expect(r.perda_resistencia_pct).toBeCloseTo(12.5, 5);
  });

  // #8 — Desvio máximo dentro do grupo seco (%)
  it("#8 desvio_max_seco_pct = 0 quando todas réplicas iguais", () => {
    const r = calcular(FE19_DUI, nominal);
    expect(r.desvio_max_seco_pct).toBeCloseTo(0, 5);
  });

  it("#8 desvio_max_seco_pct: réplicas (13,12,11) → desvio = 1/12*100 ≈ 8.333", () => {
    const r = calcular(FE19_DUI, {
      ...nominal,
      estabilidade_seca_1: 13,
      estabilidade_seca_2: 12,
      estabilidade_seca_3: 11,
    });
    expect(r.estabilidade_seca_media).toBeCloseTo(12, 5);
    expect(r.desvio_max_seco_pct).toBeCloseTo(8.33333, 4);
  });

  // #9 — Status: RRT ≥ RRT_min configurada (limite_aceite dui_rrt; default 70 % DNIT 031/2024-ES Tab. 4) — T-182
  const cond75 = { estabilidade_condicionada_1: 9.0, estabilidade_condicionada_2: 9.0, estabilidade_condicionada_3: 9.0 };
  it("#9 dui_status: RRT 87,5 ≥ 70 (default DNIT) → 1", () => {
    expect(calcular(FE19_DUI, { ...nominal, lim_dui_rrt_min: 70 }).dui_status).toBe(1);
  });
  it("#9 dui_status: RRT exatamente 75 com limite 75 → 1 (DNIT usa ≥, inclusivo)", () => {
    const r = calcular(FE19_DUI, { ...nominal, ...cond75, lim_dui_rrt_min: 75 });
    expect(r.dui_pct).toBeCloseTo(75.0, 5);
    expect(r.dui_status).toBe(1);
  });
  it("#9 dui_status: RRT 75 com obra mais exigente (80) → 0", () => {
    expect(calcular(FE19_DUI, { ...nominal, ...cond75, lim_dui_rrt_min: 80 }).dui_status).toBe(0);
  });
  it("#9 dui_status: sem lim_dui_rrt_min injetado → null (não finge aprovação)", () => {
    expect(calcular(FE19_DUI, nominal).dui_status).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// getSpec + FICHA_CATALOG lookup
// ----------------------------------------------------------------------------

describe("FE19 — lookup via getSpec / FICHA_CATALOG", () => {
  it("FICHA_CATALOG tem FE19 registrado", () => {
    expect(FICHA_CATALOG.FE19).toBe(FE19_DUI);
  });

  it("getSpec('FE19') retorna a spec", () => {
    expect(getSpec("FE19")).toBe(FE19_DUI);
  });

  it("getSpec case-insensitive: 'fe19', 'Fe19' resolvem", () => {
    expect(getSpec("fe19")).toBe(FE19_DUI);
    expect(getSpec("Fe19")).toBe(FE19_DUI);
  });
});

// ----------------------------------------------------------------------------
// Validações
// ----------------------------------------------------------------------------

describe("FE19 — regras de validação", () => {
  it("validar(spec, valores) retorna lista", () => {
    const result = validar(FE19_DUI as FichaSpec, {
      diametro_cp: 101.6,
      massa_seca_cp_1: 1200,
    });
    expect(Array.isArray(result)).toBe(true);
  });
});

// ----------------------------------------------------------------------------
// Geometria do CP — DNIT 180/2018-ME §4 a)
// ----------------------------------------------------------------------------

describe("FE19 — geometria do CP (DNIT 180/2018-ME §4 a)", () => {
  const campo = (name: string) => {
    const c = FE19_DUI.resultado_bruto.find((x) => x.name === name);
    if (!c) throw new Error(`campo ${name} ausente`);
    return buildFieldSchema(c);
  };

  // Faixas: a tolerância da norma (98–102 mm, 50–70 mm) deixou de BLOQUEAR e passou a AVISAR
  // (faixas de plausibilidade); só valor impossível (negativo, absurdo) é recusado.
  const estado = (name: string, v: number) => {
    const c = FE19_DUI.resultado_bruto.find((x) => x.name === name)!;
    return avaliarNumero(v, limitesDe(c)).estado;
  };

  it("diametro_cp: 101,6 usual; 150 e 97 só avisam e gravam; negativo é impossível", () => {
    expect(estado("diametro_cp", 101.6)).toBe("ok");
    for (const v of [150, 97]) {
      expect(estado("diametro_cp", v)).toBe("aviso");
      expect(campo("diametro_cp").safeParse(v).success).toBe(true);
    }
    expect(estado("diametro_cp", -1)).toBe("bloqueio");
    expect(campo("diametro_cp").safeParse(-1).success).toBe(false);
  });

  it("diametro_cp mantém default 101,6 mm (Marshall, dentro da tolerância da DNIT 180/2018-ME §4 a)", () => {
    const c = FE19_DUI.resultado_bruto.find((x) => x.name === "diametro_cp");
    expect(c?.default).toBe(101.6);
  });

  it.each(["altura_cp_1", "altura_cp_2", "altura_cp_3"])(
    "%s: 63,5 mm usual; 45 e 75 mm só avisam e gravam; negativo é impossível",
    (name) => {
      expect(estado(name, 63.5)).toBe("ok");
      for (const v of [45, 75]) {
        expect(estado(name, v)).toBe("aviso");
        expect(campo(name).safeParse(v).success).toBe(true);
      }
      expect(campo(name).safeParse(-1).success).toBe(false);
    },
  );
});

// ----------------------------------------------------------------------------
// T-187 — saturação exata por CP condicionado, RT por carga, Var por CP
// ----------------------------------------------------------------------------

describe("FE19 — T-187 (DNIT 180/2018-ME §5 b, §6.1, §6.4, §6.5; DNIT 136/2018-ME Eq. 1)", () => {
  const base = {
    diametro_cp: 100,
    gmm_referencia: 2.48,
    massa_seca_cp_1: 1180, massa_seca_cp_2: 1180, massa_seca_cp_3: 1180,
    massa_imersa_cp_1: 680, massa_imersa_cp_2: 680, massa_imersa_cp_3: 680,
    massa_ssd_cp_1: 1200, massa_ssd_cp_2: 1200, massa_ssd_cp_3: 1200,
    altura_cp_1: 63.5, altura_cp_2: 63.5, altura_cp_3: 63.5,
    massa_seca_cond_1: 1180, massa_seca_cond_2: 1180, massa_seca_cond_3: 1180,
    massa_imersa_cond_1: 680, massa_imersa_cond_2: 680, massa_imersa_cond_3: 680,
    massa_ssd_cond_1: 1200, massa_ssd_cond_2: 1200, massa_ssd_cond_3: 1200,
    massa_vacuo_cond_1: 1195, massa_vacuo_cond_2: 1195, massa_vacuo_cond_3: 1195,
    altura_cond_1: 63.5, altura_cond_2: 63.5, altura_cond_3: 63.5,
    estabilidade_seca_1: 1, estabilidade_seca_2: 1, estabilidade_seca_3: 1,
    estabilidade_condicionada_1: 0.8, estabilidade_condicionada_2: 0.8, estabilidade_condicionada_3: 0.8,
  };

  it("grau_saturacao_cond_1_pct: A 1180, B 680, C 1200, B' 1195, Gmm 2,480 → E 520, Va 44,19, S ≈ 33,9 → status 0", () => {
    const r = calcular(FE19_DUI, base);
    expect(r.vol_cond_1_cm3).toBeCloseTo(520, 5);
    expect(r.gmb_cond_1).toBeCloseTo(2.2692, 3);
    expect(r.var_cond_1_pct).toBeCloseTo(8.5, 1);
    expect(r.var_cond_1_status).toBe(0);
    expect(r.grau_saturacao_cond_1_pct).toBeCloseTo(33.94, 1);
    expect(r.grau_saturacao_cond_1_status).toBe(0);
  });

  it("com B' 1205 → S ≈ 56,6 → status 1; cada CP calcula a sua", () => {
    const r = calcular(FE19_DUI, { ...base, massa_vacuo_cond_2: 1205 });
    expect(r.grau_saturacao_cond_2_pct).toBeCloseTo(56.57, 1);
    expect(r.grau_saturacao_cond_2_status).toBe(1);
    expect(r.grau_saturacao_cond_3_status).toBe(0);
  });

  it("S acima de 80 % → status 0 (descartar o CP)", () => {
    const r = calcular(FE19_DUI, { ...base, massa_vacuo_cond_3: 1216 });
    expect(r.grau_saturacao_cond_3_pct).toBeGreaterThan(80);
    expect(r.grau_saturacao_cond_3_status).toBe(0);
  });

  it("sem gmm_referencia → S e Var null (não finge aprovação)", () => {
    const r = calcular(FE19_DUI, { ...base, gmm_referencia: null });
    expect(r.grau_saturacao_cond_1_pct).toBeNull();
    expect(r.var_cond_1_pct).toBeNull();
    expect(r.var_seco_1_pct).toBeNull();
  });

  it("grau_saturacao_pct e grau_saturacao_status (aproximação do grupo seco) foram removidos", () => {
    const outs = FE19_DUI.formulas.map((f) => f.output);
    expect(outs).not.toContain("grau_saturacao_pct");
    expect(outs).not.toContain("grau_saturacao_status");
  });

  it("Var por CP seco (6–8 %): Gmb 1180/520 = 2,2692 → Var 8,5 % → status 0; CP mais denso → 1", () => {
    const r = calcular(FE19_DUI, { ...base, massa_seca_cp_2: 1160, massa_ssd_cp_2: 1180, massa_imersa_cp_2: 680 });
    expect(r.gmb_seco_1).toBeCloseTo(2.2692, 3);
    expect(r.var_seco_1_pct).toBeCloseTo(8.5, 1);
    expect(r.var_seco_1_status).toBe(0);
    // 1160/500 = 2,32 → Var 6,45 %
    expect(r.var_seco_2_pct).toBeCloseTo(6.45, 1);
    expect(r.var_seco_2_status).toBe(1);
  });

  it("RT pela carga: 9000 N, D 100, H 63,5 → 2·9000/(π·100·63,5) ≈ 0,902 MPa", () => {
    const r = calcular(FE19_DUI, { ...base, carga_seca_1_n: 9000 });
    expect(r.rt_seca_1_mpa).toBeCloseTo(0.9023, 3);
    // CP 2 sem carga → cai no RT digitado
    expect(r.rt_seca_2_mpa).toBe(1);
  });

  it("RT condicionada pela carga usa altura_cond; sem carga usa estabilidade_condicionada_i", () => {
    const r = calcular(FE19_DUI, { ...base, carga_cond_1_n: 9000, altura_cond_1: 60 });
    expect(r.rt_cond_1_mpa).toBeCloseTo((2 * 9000) / (Math.PI * 100 * 60), 3);
    expect(r.rt_cond_2_mpa).toBe(0.8);
  });

  it("médias passam a ler as RT por CP (carga entra na média e no DUI)", () => {
    const r = calcular(FE19_DUI, { ...base, carga_seca_1_n: 9000 });
    expect(r.estabilidade_seca_media).toBeCloseTo((0.9023 + 1 + 1) / 3, 3);
    expect(r.dui_pct).toBeCloseTo((0.8 / (r.estabilidade_seca_media as number)) * 100, 3);
  });

  it("desvio ±10 % por CP (DNIT 136 §6): todos iguais → 0 e status 1; CPs a 25 % → status 0", () => {
    const ok = calcular(FE19_DUI, base);
    expect(ok.rt_seca_1_desvio_pct).toBeCloseTo(0, 5);
    expect(ok.rt_cond_3_desvio_pct).toBeCloseTo(0, 5);
    expect(ok.rt_desvio_status).toBe(1);
    const ruim = calcular(FE19_DUI, {
      ...base,
      estabilidade_condicionada_1: 1.0,
      estabilidade_condicionada_2: 0.6,
      estabilidade_condicionada_3: 0.8,
    });
    // média 0,8: CP1 25 %, CP2 25 %
    expect(ruim.rt_cond_1_desvio_pct).toBeCloseTo(25, 3);
    expect(ruim.rt_desvio_status).toBe(0);
  });

  it("massas/altura do conjunto condicionado e cargas: obrigatoriedade, decimals e limites", () => {
    const campo = (n: string) => {
      const c = FE19_DUI.resultado_bruto.find((x) => x.name === n);
      if (!c) throw new Error(`campo ${n} ausente`);
      return c;
    };
    for (const i of [1, 2, 3]) {
      for (const n of ["seca", "imersa", "ssd", "vacuo"]) {
        expect(campo(`massa_${n}_cond_${i}`).required).toBe(true);
        expect(campo(`massa_${n}_cond_${i}`).decimals).toBe(1);
      }
      expect(campo(`altura_cond_${i}`).min).toBe(50);
      expect(campo(`altura_cond_${i}`).max).toBe(70);
      expect(campo(`carga_seca_${i}_n`).required).toBeFalsy();
      expect(campo(`carga_cond_${i}_n`).max).toBe(100000);
    }
  });

  it("registro do condicionamento: defaults e alertas de faixa (180 §6.5 g)–h))", () => {
    const campo = (n: string) => {
      const c = [...FE19_DUI.atributos, ...FE19_DUI.resultado_bruto].find((x) => x.name === n);
      if (!c) throw new Error(`campo ${n} ausente`);
      return c;
    };
    const roda = (n: string, v: number) => {
      const out: string[] = [];
      for (const val of campo(n).validations ?? []) {
        const ok = val.regra({ value: v, all_values: { [n]: v }, spec: FE19_DUI });
        if (!ok) out.push(val.severidade);
      }
      return out;
    };
    expect(campo("congelamento_temp_c").default).toBe(-18);
    expect(campo("congelamento_h").default).toBe(16);
    expect(campo("banho_60_h").default).toBe(24);
    expect(campo("banho_25_h").default).toBe(2);
    expect(roda("congelamento_temp_c", -18)).toEqual([]);
    expect(roda("congelamento_temp_c", -10)).toEqual(["alerta"]);
    expect(roda("congelamento_h", 15)).toEqual(["alerta"]);
    expect(roda("congelamento_h", 17)).toEqual([]);
    expect(roda("banho_60_h", 26)).toEqual(["alerta"]);
    expect(roda("banho_60_h", 24)).toEqual([]);
    expect(roda("banho_25_h", 4)).toEqual(["alerta"]);
    expect(roda("banho_25_h", 2.5)).toEqual([]);
  });

  it("outputs_principais referencia outputs existentes", () => {
    const outs = new Set(FE19_DUI.formulas.map((f) => f.output));
    expect(FE19_DUI.outputs_principais).toEqual([
      "dui_pct",
      "dui_status",
      "grau_saturacao_cond_1_pct",
      "grau_saturacao_cond_2_pct",
      "grau_saturacao_cond_3_pct",
      "rt_desvio_status",
    ]);
    for (const o of FE19_DUI.outputs_principais ?? []) expect(outs.has(o)).toBe(true);
  });

  it("nenhuma nota fala em 'Pendente T-187'", () => {
    for (const f of FE19_DUI.formulas) expect(f.nota ?? "").not.toContain("Pendente T-187");
  });
});
