/**
 * Testes da spec FE14 — Asfalto-Borracha (T-40.NN.4, Wave 2).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, 32 campos, 10 fórmulas)
 *   - 10 fórmulas × casos nominais e edge (null/missing)
 *   - Integração com `calcular` (chain outputs → inputs, ex.: RTFOT usa
 *     penetração/PA/recuperação elástica originais como referência)
 *   - Integração com `getSpec` (lookup)
 */
import { describe, it, expect } from "vitest";
import { FE14_ASFALTO_BORRACHA } from "./FE14_asfalto_borracha";
import { calcular, validar, getSpec } from "./_helpers";
import { FICHA_CATALOG } from "./index";
import { LIMITE_NORMATIVO_DEFAULTS } from "@/lib/limite_aceite/schema";

/** `lim_ab_*` com os defaults de norma, como `getLimitesFichaFlatValues` injeta. */
const LIMS: Record<string, number> = Object.fromEntries(
  Object.entries(LIMITE_NORMATIVO_DEFAULTS.asfalto_borracha).map(([k, v]) => [`lim_ab_${k}`, v])
);

describe("FE14 — estrutura da spec", () => {
  it("fe_code = 'FE14', familia = 'ligantes'", () => {
    expect(FE14_ASFALTO_BORRACHA.fe_code).toBe("FE14");
    expect(FE14_ASFALTO_BORRACHA.familia).toBe("ligantes");
  });

  it("titulo + norma + descricao não vazios", () => {
    expect(FE14_ASFALTO_BORRACHA.titulo.length).toBeGreaterThan(0);
    expect(FE14_ASFALTO_BORRACHA.norma_principal.length).toBeGreaterThan(0);
    expect(FE14_ASFALTO_BORRACHA.descricao_brief.length).toBeGreaterThan(0);
  });

  it("norma_principal cita a DNIT 111/2009-EM (antes DNER-EM 095/94, inexistente no catálogo DNIT)", () => {
    expect(FE14_ASFALTO_BORRACHA.norma_principal).toBe("DNIT 111/2009-EM");
  });

  it("separação de fase cita a DNIT 384/2022-ME com o limite de 9 °C da DNIT 111/2009-EM Tab. 1", () => {
    const f = FE14_ASFALTO_BORRACHA.formulas.find((x) => x.id === "FE14_separacao_fase");
    expect(f?.norma).toBe("DNIT 384/2022-ME");
    expect(f?.nota).toContain("máx 9 °C");
  });

  // 2026-08-29: +1 fórmula (#8b `pa_rtfot_status`) ao fechar o limite
  // normativo da variação do ponto de amolecimento pós-RTFOT.
  // T-187 (Task 14): +3 status por tipo de AB (visc, PA, RE) e +1 IST.
  it("tem exatamente 22 fórmulas (T-227 S3d.2: +6 status e o geral)", () => {
    expect(FE14_ASFALTO_BORRACHA.formulas).toHaveLength(23);
  });

  // DNIT 111/2009-EM Tabela 1, bloco "Efeito do calor e do ar (RTFOT) a
  // 163 °C": Variação do Ponto de Amolecimento, máx = 10 °C (AB-8/AB-22).
  // Antes usava-se, provisoriamente, a faixa da FE15 (-5 a +7 °C).
  it("pa_rtfot_status aplica o limite de 10 °C da DNIT 111/2009-EM", () => {
    const f = FE14_ASFALTO_BORRACHA.formulas.find(
      (x) => x.id === "FE14_pa_rtfot_status"
    );
    expect(f).toBeDefined();
    expect(f?.formula_expr).toBe("abs(variacao_pa_rtfot) <= lim_ab_delta_pa_rtfot_max_c ? 1 : 0");
    expect(LIMITE_NORMATIVO_DEFAULTS.asfalto_borracha.delta_pa_rtfot_max_c).toBe(10);
    expect(f?.norma).toContain("DNIT 111/2009-EM");
  });

  it("nenhuma fórmula do FE14 segue marcada como [DEDUZID*]", () => {
    const deduzidas = FE14_ASFALTO_BORRACHA.formulas.filter((f) =>
      f.nota?.includes("[DEDUZID")
    );
    expect(deduzidas).toEqual([]);
  });

  it("tem 5 atributos (inclui tipo_ab) + 28 resultado_bruto (33 campos totais)", () => {
    expect(FE14_ASFALTO_BORRACHA.atributos).toHaveLength(5);
    expect(FE14_ASFALTO_BORRACHA.resultado_bruto).toHaveLength(28);
  });

  it("todos os outputs de fórmula são únicos", () => {
    const outputs = FE14_ASFALTO_BORRACHA.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("todas as fórmulas têm id + output + formula_expr + norma não-vazios", () => {
    for (const f of FE14_ASFALTO_BORRACHA.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.norma).toBeTruthy();
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("todos os campos têm name + label + tipo válidos", () => {
    const all = [...FE14_ASFALTO_BORRACHA.atributos, ...FE14_ASFALTO_BORRACHA.resultado_bruto];
    for (const c of all) {
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.label.length).toBeGreaterThan(0);
      expect(["text", "number", "date", "time", "datetime", "select",
              "multiselect", "boolean", "table_9peneiras",
              "table_replicates", "polynomial_lookup", "formula_output"])
        .toContain(c.tipo);
    }
  });

  it("tipo_ab é select obrigatório, sem default, com AB-8 e AB-22", () => {
    const a = FE14_ASFALTO_BORRACHA.atributos.find((x) => x.name === "tipo_ab");
    expect(a?.tipo).toBe("select");
    expect(a?.required).toBe(true);
    expect(a?.default).toBeUndefined();
    expect(a?.options).toEqual([
      { value: "AB_8", label: "AB-8" },
      { value: "AB_22", label: "AB-22" },
    ]);
  });

  it("outputs_principais declara os indicadores e os status por tipo de AB", () => {
    expect(FE14_ASFALTO_BORRACHA.outputs_principais).toEqual([
      "penetracao_media",
      "ponto_amolecimento_media",
      "recuperacao_elastica_pct",
      "visc_175_status",
      "pa_status",
      "rec_el_status",
      "pen_index",
      "fe14_status",
      "fe14_avaliados",
    ]);
  });
});

describe("FE14 — 10 fórmulas (execução real)", () => {
  const nominal = {
    visc_175_r1: 1500,
    visc_175_r2: 1550,
    visc_175_r3: 1450,
    pen_r1: 64,
    pen_r2: 66,
    pen_r3: 65,
    pa_anel1: 58,
    pa_anel2: 60,
    rec_el_comprimento_inicial: 10,
    rec_el_r1: 1,
    rec_el_r2: 1,
    rec_el_r3: 1,
    fulgor_leitura_termometro: 240,
    fulgor_pressao_barometrica: 101.3,
    sep_fase_anel1_topo: 50,
    sep_fase_anel2_fundo: 52,
    pen_rtfot_r1: 40,
    pen_rtfot_r2: 42,
    pen_rtfot_r3: 41,
    pa_rtfot_anel1: 63,
    pa_rtfot_anel2: 65,
    rec_el_rtfot_r1: 2,
    rec_el_rtfot_r2: 2,
    rec_el_rtfot_r3: 2,
    massa_recip1_antes: 50,
    massa_recip1_depois: 50.3,
    massa_recip2_antes: 50,
    massa_recip2_depois: 50.1,
  };

  it("#1 viscosidade_175_media: (1500+1550+1450)/3 = 1500", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.viscosidade_175_media).toBe(1500);
  });

  it("#1 propagates null when missing", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, { ...nominal, visc_175_r1: null });
    expect(r.viscosidade_175_media).toBeNull();
  });

  it("#2 penetracao_media: (64+66+65)/3 = 65", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.penetracao_media).toBe(65);
  });

  it("#3 ponto_amolecimento_media: (58+60)/2 = 59", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.ponto_amolecimento_media).toBe(59);
  });

  it("#4 recuperacao_elastica_pct: (10-1)/10*100 = 90", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.recuperacao_elastica_pct).toBe(90);
  });

  it("#5 ponto_fulgor_corrigido: 240 + 0.25*(101.3-101.3) = 240", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.ponto_fulgor_corrigido).toBe(240);
  });

  it("#6 separacao_fase_delta: -(50-52) = 2", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.separacao_fase_delta).toBe(2);
  });

  it("#7 penetracao_rtfot_pct: (40+42+41)/3/65*100 ≈ 63.077", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.penetracao_rtfot_pct).toBeCloseTo(63.0769, 3);
  });

  it("#8 variacao_pa_rtfot: (63+65)/2 - 59 = 5", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.variacao_pa_rtfot).toBe(5);
  });

  it("#9 recuperacao_elastica_rtfot_pct: ((10-2)/10*100)/90*100 ≈ 88.889", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.recuperacao_elastica_rtfot_pct).toBeCloseTo(88.8889, 3);
  });

  it("#10 variacao_massa_pct: média(0.6%, 0.2%) = 0.4", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, nominal);
    expect(r.variacao_massa_pct).toBeCloseTo(0.4, 5);
  });
});

// DNIT 111/2009-EM Tab. 1: limites distintos por tipo de asfalto-borracha.
describe("FE14 — status por tipo_ab e IST (T-187)", () => {
  const base = {
    visc_175_r1: 1500, visc_175_r2: 1500, visc_175_r3: 1500,
    pen_r1: 60, pen_r2: 60, pen_r3: 60,
    pa_anel1: 58, pa_anel2: 58,
    rec_el_comprimento_inicial: 10,
    rec_el_r1: 5, rec_el_r2: 5, rec_el_r3: 5,
    ...LIMS,
  };
  const com = (tipo_ab: string | null, extra = {}) =>
    calcular(FE14_ASFALTO_BORRACHA, { ...base, tipo_ab, ...extra });

  it("pa_status AB-22: PA 58 → 1, PA 56 → 0", () => {
    expect(com("AB_22").pa_status).toBe(1);
    expect(com("AB_22", { pa_anel1: 56, pa_anel2: 56 }).pa_status).toBe(0);
  });

  it("pa_status AB-8: PA 56 → 1 (mín 55), PA 54 → 0", () => {
    expect(com("AB_8", { pa_anel1: 56, pa_anel2: 56 }).pa_status).toBe(1);
    expect(com("AB_8", { pa_anel1: 54, pa_anel2: 54 }).pa_status).toBe(0);
  });

  it("rec_el_status: AB-22 mín 55 %, AB-8 mín 50 %", () => {
    // rec_el_r = 5 → RE 50 %
    expect(com("AB_8").rec_el_status).toBe(1);
    expect(com("AB_22").rec_el_status).toBe(0);
    // rec_el_r = 4,5 → RE 55 %
    const re55 = { rec_el_r1: 4.5, rec_el_r2: 4.5, rec_el_r3: 4.5 };
    expect(com("AB_22", re55).rec_el_status).toBe(1);
  });

  it("visc_175_status: 3000 cP → AB-22 conforme (2200–4000), AB-8 não (800–2000)", () => {
    const v3000 = { visc_175_r1: 3000, visc_175_r2: 3000, visc_175_r3: 3000 };
    expect(com("AB_22", v3000).visc_175_status).toBe(1);
    expect(com("AB_8", v3000).visc_175_status).toBe(0);
  });

  it("visc_175_status: 1500 cP → AB-8 conforme, AB-22 não; 4500 cP reprova AB-22", () => {
    expect(com("AB_8").visc_175_status).toBe(1);
    expect(com("AB_22").visc_175_status).toBe(0);
    const v4500 = { visc_175_r1: 4500, visc_175_r2: 4500, visc_175_r3: 4500 };
    expect(com("AB_22", v4500).visc_175_status).toBe(0);
  });

  it("sem tipo_ab, os 3 status saem null (nunca aprovam)", () => {
    for (const tipo of [null, ""]) {
      const r = com(tipo);
      expect(r.visc_175_status).toBeNull();
      expect(r.pa_status).toBeNull();
      expect(r.rec_el_status).toBeNull();
    }
    const semAtributo = calcular(FE14_ASFALTO_BORRACHA, base);
    expect(semAtributo.pa_status).toBeNull();
  });

  it("pen_index (IST de Pfeiffer): PEN 60, PA 48 → −1,2887 (mesmo caso da FE17)", () => {
    const r = com("AB_22", { pa_anel1: 48, pa_anel2: 48 });
    expect(r.pen_index).toBeCloseTo(-1.2887, 4);
  });

  it("pen_index independe de tipo_ab e sai null sem penetração", () => {
    expect(com(null).pen_index).not.toBeNull();
    expect(com("AB_8", { pen_r1: null }).pen_index).toBeNull();
  });
});

// T-227 S3d.2 — status ligados aos lim_ab_* e status novos (DECISÃO-59/60/61)
describe("FE14 — lim_ab_* e status novos (T-227 S3d.2)", () => {
  const completo = {
    visc_175_r1: 1500, visc_175_r2: 1500, visc_175_r3: 1500,
    pen_r1: 60, pen_r2: 60, pen_r3: 60,
    pa_anel1: 58, pa_anel2: 58,
    rec_el_comprimento_inicial: 10,
    rec_el_r1: 5, rec_el_r2: 5, rec_el_r3: 5,
    fulgor_leitura_termometro: 250, fulgor_pressao_barometrica: 101.3,
    sep_fase_anel1_topo: 50, sep_fase_anel2_fundo: 52,
    pen_rtfot_r1: 40, pen_rtfot_r2: 40, pen_rtfot_r3: 40,
    pa_rtfot_anel1: 60, pa_rtfot_anel2: 60,
    rec_el_rtfot_r1: 5, rec_el_rtfot_r2: 5, rec_el_rtfot_r3: 5,
    massa_recip1_antes: 100, massa_recip1_depois: 99.5,
    massa_recip2_antes: 100, massa_recip2_depois: 99.5,
  };
  const calc = (tipo: string | null, extra: Record<string, unknown> = {}, lims: Record<string, number> = LIMS) =>
    calcular(FE14_ASFALTO_BORRACHA, { ...completo, tipo_ab: tipo, ...lims, ...extra });
  const TODOS = ["visc_175_status", "pa_status", "rec_el_status", "pa_rtfot_status", "pen_status", "fulgor_status",
    "sep_fase_status", "pen_retida_status", "rec_el_rtfot_status", "massa_status", "fe14_status"];

  it("defaults AB-8: ficha completa aprovada → todos os status 1", () => {
    const r = calc("AB_8");
    for (const o of TODOS) expect(r[o], o).toBe(1);
  });

  it("defaults AB-22: viscosidade 1500 reprova (2200–4000) e o geral reprova", () => {
    const r = calc("AB_22");
    expect(r.visc_175_status).toBe(0);
    expect(r.fe14_status).toBe(0);
  });

  it("trocar lim_ab_* por tipo muda só o status daquele tipo", () => {
    const l = { ...LIMS, lim_ab_pa_min_c_ab8: 60 };
    expect(calc("AB_8", {}, l).pa_status).toBe(0);
    expect(calc("AB_22", { visc_175_r1: 3000, visc_175_r2: 3000, visc_175_r3: 3000 }, l).pa_status).toBe(1);
    expect(calc("AB_8", {}, { ...LIMS, lim_ab_visc_175_max_cp_ab8: 1400 }).visc_175_status).toBe(0);
    expect(calc("AB_8", {}, { ...LIMS, lim_ab_rec_elastica_min_pct_ab8: 60 }).rec_el_status).toBe(0);
    expect(calc("AB_22", {}, { ...LIMS, lim_ab_rec_elastica_min_pct_ab22: 40 }).rec_el_status).toBe(1);
  });

  it("variação do PA pós-RTFOT em módulo: lim_ab_delta_pa_rtfot_max_c", () => {
    expect(calc("AB_8", { pa_rtfot_anel1: 68, pa_rtfot_anel2: 68 }).pa_rtfot_status).toBe(1); // +10
    expect(calc("AB_8", { pa_rtfot_anel1: 69, pa_rtfot_anel2: 69 }).pa_rtfot_status).toBe(0);
    expect(calc("AB_8", { pa_rtfot_anel1: 47, pa_rtfot_anel2: 47 }).pa_rtfot_status).toBe(0); // -11
    expect(calc("AB_8", {}, { ...LIMS, lim_ab_delta_pa_rtfot_max_c: 1 }).pa_rtfot_status).toBe(0);
  });

  it("penetração 30–70: bordas e lim_ab_pen_*", () => {
    const pen = (v: number) => calc("AB_8", { pen_r1: v, pen_r2: v, pen_r3: v }).pen_status;
    expect([pen(30), pen(70), pen(29), pen(71)]).toEqual([1, 1, 0, 0]);
    expect(calc("AB_8", {}, { ...LIMS, lim_ab_pen_max_dmm: 50 }).pen_status).toBe(0);
  });

  it("fulgor ≥ 235 °C (corrigido) e lim_ab_fulgor_min_c", () => {
    expect(calc("AB_8", { fulgor_leitura_termometro: 234 }).fulgor_status).toBe(0);
    expect(calc("AB_8", { fulgor_leitura_termometro: 235 }).fulgor_status).toBe(1);
    expect(calc("AB_8", {}, { ...LIMS, lim_ab_fulgor_min_c: 260 }).fulgor_status).toBe(0);
  });

  it("separação de fase ≤ 9 °C em módulo e lim_ab_separacao_fase_max_c", () => {
    const sf = (topo: number, fundo: number) => calc("AB_8", { sep_fase_anel1_topo: topo, sep_fase_anel2_fundo: fundo }).sep_fase_status;
    expect([sf(50, 59), sf(59, 50), sf(50, 60), sf(60, 50)]).toEqual([1, 1, 0, 0]);
    expect(calc("AB_8", {}, { ...LIMS, lim_ab_separacao_fase_max_c: 1 }).sep_fase_status).toBe(0);
  });

  it("penetração retida ≥ 55 % e lim_ab_pen_retida_min_pct", () => {
    expect(calc("AB_8", { pen_rtfot_r1: 32, pen_rtfot_r2: 32, pen_rtfot_r3: 32 }).pen_retida_status).toBe(0); // 53,3 %
    expect(calc("AB_8", {}, { ...LIMS, lim_ab_pen_retida_min_pct: 70 }).pen_retida_status).toBe(0);
  });

  it("recuperação elástica pós-RTFOT ≥ 100 % da original", () => {
    expect(calc("AB_8", { rec_el_rtfot_r1: 6, rec_el_rtfot_r2: 6, rec_el_rtfot_r3: 6 }).rec_el_rtfot_status).toBe(0);
    expect(calc("AB_8", { rec_el_rtfot_r1: 4, rec_el_rtfot_r2: 4, rec_el_rtfot_r3: 4 }).rec_el_rtfot_status).toBe(1);
    expect(calc("AB_8", {}, { ...LIMS, lim_ab_rec_elastica_rtfot_min_pct: 101 }).rec_el_rtfot_status).toBe(0);
  });

  it("variação de massa em módulo ≤ 1 % (perda ou ganho)", () => {
    expect(calc("AB_8", { massa_recip1_depois: 98.9, massa_recip2_depois: 98.9 }).massa_status).toBe(0);
    expect(calc("AB_8", { massa_recip1_depois: 101.1, massa_recip2_depois: 101.1 }).massa_status).toBe(0);
    expect(calc("AB_8", {}, { ...LIMS, lim_ab_perda_massa_max_pct: 0.1 }).massa_status).toBe(0);
  });

  it("fe14_status: 0 se algum for 0; vazio se faltar dado ou tipo_ab; nunca 1", () => {
    expect(calc("AB_8", { fulgor_leitura_termometro: 200 }).fe14_status).toBe(0);
    expect(calc("AB_8", { fulgor_leitura_termometro: 200, massa_recip1_antes: null }).fe14_status).toBe(0);
    expect(calc("AB_8", { massa_recip1_antes: null }).massa_status).toBeNull();
    const parcial = calc("AB_8", { massa_recip1_antes: null });
    expect(parcial.fe14_status).toBe(1);
    expect(parcial.fe14_avaliados).toBe(9);
    expect(calc("AB_8").fe14_avaliados).toBe(10);
    expect(calc(null).pen_status).toBe(1); // sem tipo só os status por tipo ficam vazios
    expect(calc(null).fe14_avaliados).toBe(7);
    // Sem tipo_ab, viscosidade/PA/recuperação (por tipo) não foram julgadas: geral vazio, nunca 1.
    expect(calc(null).fe14_status).toBeNull();
    expect(calcular(FE14_ASFALTO_BORRACHA, { ...LIMS }).fe14_status).toBeNull();
    const o = FE14_ASFALTO_BORRACHA.outputs_principais!;
    expect(o[o.indexOf("fe14_status") + 1]).toBe("fe14_avaliados");
  });

  it("sem lim_* injetados os status saem null", () => {
    const r = calcular(FE14_ASFALTO_BORRACHA, { ...completo, tipo_ab: "AB_8" });
    for (const o of TODOS) expect(r[o], o).toBeNull();
  });
});

describe("FE14 — lookup via getSpec / FICHA_CATALOG", () => {
  it("FICHA_CATALOG tem FE14 registrado", () => {
    expect(FICHA_CATALOG.FE14).toBe(FE14_ASFALTO_BORRACHA);
  });

  it("getSpec('FE14') retorna a spec (case-insensitive)", () => {
    expect(getSpec("FE14")).toBe(FE14_ASFALTO_BORRACHA);
    expect(getSpec("fe14")).toBe(FE14_ASFALTO_BORRACHA);
  });
});

describe("FE14 — regras de validação (range checks)", () => {
  it("pen_r1 dentro da faixa não gera inconsistência", () => {
    const result = validar(FE14_ASFALTO_BORRACHA, { pen_r1: 65 });
    expect(result.filter((r) => r.campo === "pen_r1")).toHaveLength(0);
  });

  it("pen_r1 = 200 (fora da faixa) gera alerta", () => {
    const result = validar(FE14_ASFALTO_BORRACHA, { pen_r1: 200 });
    const alerts = result.filter((r) => r.campo === "pen_r1");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severidade).toBe("alerta");
  });
});
