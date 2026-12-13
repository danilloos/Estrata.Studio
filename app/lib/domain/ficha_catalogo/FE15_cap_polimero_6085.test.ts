/**
 * Testes da spec FE15 — CAP Polímero 60/85 (T-40.NN.4, Wave 2).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, 38 campos, 12 fórmulas)
 *   - 12 fórmulas × casos nominais e edge (null/missing) — inclui 3
 *     temperaturas de viscosidade (135/150/177°C), diferencial de FE14.
 *   - Integração com `calcular` e `getSpec`.
 */
import { describe, it, expect } from "vitest";
import { FE15_CAP_POLIMERO_6085 } from "./FE15_cap_polimero_6085";
import { calcular, validar, getSpec } from "./_helpers";
import { FICHA_CATALOG } from "./index";
import { LIMITE_NORMATIVO_DEFAULTS } from "@/lib/limite_aceite/schema";

/** `lim_cap6085_*` com os defaults de norma, como `getLimitesFichaFlatValues` injeta. */
const LIMS: Record<string, number> = Object.fromEntries(
  Object.entries(LIMITE_NORMATIVO_DEFAULTS.cap_polimero_60_85).map(([k, v]) => [`lim_cap6085_${k}`, v])
);

describe("FE15 — estrutura da spec", () => {
  it("fe_code = 'FE15', familia = 'ligantes'", () => {
    expect(FE15_CAP_POLIMERO_6085.fe_code).toBe("FE15");
    expect(FE15_CAP_POLIMERO_6085.familia).toBe("ligantes");
  });

  it("titulo + norma + descricao não vazios", () => {
    expect(FE15_CAP_POLIMERO_6085.titulo.length).toBeGreaterThan(0);
    expect(FE15_CAP_POLIMERO_6085.norma_principal.length).toBeGreaterThan(0);
    expect(FE15_CAP_POLIMERO_6085.descricao_brief.length).toBeGreaterThan(0);
  });

  it("norma_principal cita a DNIT 129/2011-EM (antes DNER-ME 026/94 + ABNT NBR 15184)", () => {
    expect(FE15_CAP_POLIMERO_6085.norma_principal).toBe("DNIT 129/2011-EM");
  });

  it("recuperação elástica cita a DNIT 130/2010-ME (alongamento 20 cm, default do campo)", () => {
    const f = FE15_CAP_POLIMERO_6085.formulas.find((x) => x.id === "FE15_recuperacao_elastica");
    expect(f?.norma).toBe("DNIT 130/2010-ME");
    const l0 = FE15_CAP_POLIMERO_6085.resultado_bruto.find((c) => c.name === "rec_el_comprimento_inicial");
    expect(l0?.default).toBe(20);
  });

  it("tem exatamente 13 fórmulas (12 + IST, T-187)", () => {
    expect(FE15_CAP_POLIMERO_6085.formulas).toHaveLength(27); // 13 + 12 status + fe15_avaliados + fe15_status (S3d.2/S3d.3)
  });

  it("tem 4 atributos + 34 resultado_bruto (38 campos totais)", () => {
    expect(FE15_CAP_POLIMERO_6085.atributos).toHaveLength(4);
    expect(FE15_CAP_POLIMERO_6085.resultado_bruto).toHaveLength(34);
  });

  it("todos os outputs de fórmula são únicos", () => {
    const outputs = FE15_CAP_POLIMERO_6085.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("todas as fórmulas têm id + output + formula_expr + norma não-vazios", () => {
    for (const f of FE15_CAP_POLIMERO_6085.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.norma).toBeTruthy();
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("todos os campos têm name + label + tipo válidos", () => {
    const all = [...FE15_CAP_POLIMERO_6085.atributos, ...FE15_CAP_POLIMERO_6085.resultado_bruto];
    for (const c of all) {
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.label.length).toBeGreaterThan(0);
      expect(["text", "number", "date", "time", "datetime", "select",
              "multiselect", "boolean", "table_9peneiras",
              "table_replicates", "polynomial_lookup", "formula_output"])
        .toContain(c.tipo);
    }
  });

  it("outputs_principais declara os indicadores e o IST", () => {
    expect(FE15_CAP_POLIMERO_6085.outputs_principais).toEqual([
      "penetracao_media",
      "ponto_amolecimento_media",
      "recuperacao_elastica_pct",
      "pen_index",
      "fe15_status",
      "fe15_avaliados",
    ]);
  });
});

describe("FE15 — 12 fórmulas (execução real)", () => {
  const nominal = {
    visc_135_r1: 1000,
    visc_135_r2: 1050,
    visc_135_r3: 950,
    visc_150_r1: 800,
    visc_150_r2: 850,
    visc_150_r3: 750,
    visc_177_r1: 500,
    visc_177_r2: 550,
    visc_177_r3: 450,
    pen_r1: 55,
    pen_r2: 57,
    pen_r3: 56,
    pa_anel1: 63,
    pa_anel2: 65,
    rec_el_comprimento_inicial: 20,
    rec_el_r1: 2,
    rec_el_r2: 2,
    rec_el_r3: 2,
    fulgor_leitura_termometro: 240,
    fulgor_pressao_barometrica: 101.3,
    sep_fase_anel1_topo: 50,
    sep_fase_anel2_fundo: 53,
    pen_rtfot_r1: 35,
    pen_rtfot_r2: 37,
    pen_rtfot_r3: 36,
    pa_rtfot_anel1: 68,
    pa_rtfot_anel2: 70,
    rec_el_rtfot_r1: 3,
    rec_el_rtfot_r2: 3,
    rec_el_rtfot_r3: 3,
    massa_recip1_antes: 50,
    massa_recip1_depois: 50.4,
    massa_recip2_antes: 50,
    massa_recip2_depois: 50.2,
  };

  it("#1 viscosidade_135_media: (1000+1050+950)/3 = 1000", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.viscosidade_135_media).toBe(1000);
  });

  it("#1 propagates null when missing", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, { ...nominal, visc_135_r1: null });
    expect(r.viscosidade_135_media).toBeNull();
  });

  it("#2 viscosidade_150_media: (800+850+750)/3 = 800", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.viscosidade_150_media).toBe(800);
  });

  it("#3 viscosidade_177_media: (500+550+450)/3 = 500", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.viscosidade_177_media).toBe(500);
  });

  it("#4 penetracao_media: (55+57+56)/3 = 56", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.penetracao_media).toBe(56);
  });

  it("#5 ponto_amolecimento_media: (63+65)/2 = 64", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.ponto_amolecimento_media).toBe(64);
  });

  it("#6 recuperacao_elastica_pct: (20-2)/20*100 = 90", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.recuperacao_elastica_pct).toBe(90);
  });

  it("#7 ponto_fulgor_corrigido: 240 + 0.25*(101.3-101.3) = 240", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.ponto_fulgor_corrigido).toBe(240);
  });

  it("#8 separacao_fase_delta: -(50-53) = 3", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.separacao_fase_delta).toBe(3);
  });

  it("#9 penetracao_rtfot_pct: (35+36+37)/3/56*100 ≈ 64.286", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.penetracao_rtfot_pct).toBeCloseTo(64.2857, 3);
  });

  it("#10 variacao_pa_rtfot: (68+70)/2 - 64 = 5", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.variacao_pa_rtfot).toBe(5);
  });

  it("#11 recuperacao_elastica_rtfot_pct: ((20-3)/20*100)/90*100 ≈ 94.444", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.recuperacao_elastica_rtfot_pct).toBeCloseTo(94.4444, 3);
  });

  it("#12 variacao_massa_pct: média(0.8%, 0.4%) = 0.6", () => {
    const r = calcular(FE15_CAP_POLIMERO_6085, nominal);
    expect(r.variacao_massa_pct).toBeCloseTo(0.6, 5);
  });
});

describe("FE15 — pen_index (IST de Pfeiffer, DNIT 095/2006-EM Tab. 1 Obs. (1))", () => {
  const base = {
    pen_r1: 60, pen_r2: 60, pen_r3: 60,
    pa_anel1: 48, pa_anel2: 48,
  };

  it("PEN 60, PA 48 → −1,2887 (mesmo caso da FE17)", () => {
    expect(calcular(FE15_CAP_POLIMERO_6085, base).pen_index).toBeCloseTo(-1.2887, 4);
  });

  it("sem penetração, o IST sai null", () => {
    expect(calcular(FE15_CAP_POLIMERO_6085, { ...base, pen_r1: null }).pen_index).toBeNull();
  });

});

// T-227 S3d.2 — status por parâmetro (DNIT 129/2011-EM Tab. 1) lendo lim_cap6085_*
describe("FE15 — lim_cap6085_* e status (T-227 S3d.2)", () => {
  const completo = {
    visc_135_r1: 1000, visc_135_r2: 1050, visc_135_r3: 950,
    visc_150_r1: 800, visc_150_r2: 850, visc_150_r3: 750,
    visc_177_r1: 500, visc_177_r2: 550, visc_177_r3: 450,
    pen_r1: 55, pen_r2: 57, pen_r3: 56,
    pa_anel1: 63, pa_anel2: 65,
    rec_el_comprimento_inicial: 20, rec_el_r1: 2, rec_el_r2: 2, rec_el_r3: 2,
    fulgor_leitura_termometro: 240, fulgor_pressao_barometrica: 101.3,
    sep_fase_anel1_topo: 50, sep_fase_anel2_fundo: 53,
    pen_rtfot_r1: 35, pen_rtfot_r2: 37, pen_rtfot_r3: 36,
    pa_rtfot_anel1: 68, pa_rtfot_anel2: 70,
    rec_el_rtfot_r1: 3, rec_el_rtfot_r2: 3, rec_el_rtfot_r3: 3,
    massa_recip1_antes: 50, massa_recip1_depois: 50.4,
    massa_recip2_antes: 50, massa_recip2_depois: 50.2,
  };
  const calc = (extra: Record<string, unknown> = {}, lims: Record<string, number> = LIMS) =>
    calcular(FE15_CAP_POLIMERO_6085, { ...completo, ...lims, ...extra });
  const TODOS = ["visc_135_status", "visc_150_status", "visc_177_status", "pen_status", "pa_status", "rec_el_status",
    "fulgor_status", "sep_fase_status", "pen_retida_status", "pa_rtfot_status", "rec_el_retida_status", "massa_status",
    "fe15_status"];

  it("defaults: ficha completa aprovada → todos os status 1", () => {
    const r = calc();
    for (const o of TODOS) expect(r[o], o).toBe(1);
  });

  it("viscosidades máximas 3000/2000/1000 cP: no limite aprova, acima reprova", () => {
    const v = (t: string, x: number) => calc({ [`visc_${t}_r1`]: x, [`visc_${t}_r2`]: x, [`visc_${t}_r3`]: x });
    expect(v("135", 3000).visc_135_status).toBe(1);
    expect(v("135", 3001).visc_135_status).toBe(0);
    expect(v("150", 2000).visc_150_status).toBe(1);
    expect(v("150", 2001).visc_150_status).toBe(0);
    expect(v("177", 1000).visc_177_status).toBe(1);
    expect(v("177", 1001).visc_177_status).toBe(0);
  });

  it("penetração 40–70 e PA ≥ 60 °C", () => {
    const pen = (x: number) => calc({ pen_r1: x, pen_r2: x, pen_r3: x }).pen_status;
    expect([pen(40), pen(70), pen(39), pen(71)]).toEqual([1, 1, 0, 0]);
    const pa = (x: number) => calc({ pa_anel1: x, pa_anel2: x }).pa_status;
    expect([pa(60), pa(59)]).toEqual([1, 0]);
  });

  it("recuperação elástica ≥ 85 % e fulgor ≥ 235 °C", () => {
    // RE = (20 - r)/20*100: r = 3 → 85 %
    const re = (r: number) => calc({ rec_el_r1: r, rec_el_r2: r, rec_el_r3: r }).rec_el_status;
    expect([re(3), re(3.1)]).toEqual([1, 0]);
    expect(calc({ fulgor_leitura_termometro: 235 }).fulgor_status).toBe(1);
    expect(calc({ fulgor_leitura_termometro: 234 }).fulgor_status).toBe(0);
  });

  it("separação de fase ≤ 5 °C em módulo (DNIT 129, não os 9 °C da FE14)", () => {
    const sf = (t: number, f: number) => calc({ sep_fase_anel1_topo: t, sep_fase_anel2_fundo: f }).sep_fase_status;
    expect([sf(50, 55), sf(55, 50), sf(50, 56), sf(56, 50)]).toEqual([1, 1, 0, 0]);
  });

  it("penetração retida ≥ 60 %", () => {
    // pen 56: 60 % = 33,6
    const pr = (x: number) => calc({ pen_rtfot_r1: x, pen_rtfot_r2: x, pen_rtfot_r3: x }).pen_retida_status;
    expect([pr(34), pr(33)]).toEqual([1, 0]);
  });

  it("Δ PA pós-RTFOT com sinal, −5 a +7 (DECISÃO-61): não é módulo", () => {
    // PA original 64
    const dp = (x: number) => calc({ pa_rtfot_anel1: x, pa_rtfot_anel2: x }).pa_rtfot_status;
    expect([dp(71), dp(59), dp(72), dp(58)]).toEqual([1, 1, 0, 0]);
    expect(calc({}, { ...LIMS, lim_cap6085_delta_pa_rtfot_max_c: 4 }).pa_rtfot_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap6085_delta_pa_rtfot_min_c: 6 }).pa_rtfot_status).toBe(0);
  });

  it("recuperação elástica retida ≥ 80 % e variação de massa em módulo ≤ 1 %", () => {
    expect(calc({ rec_el_rtfot_r1: 7, rec_el_rtfot_r2: 7, rec_el_rtfot_r3: 7 }).rec_el_retida_status).toBe(0);
    expect(calc({ massa_recip1_depois: 49, massa_recip2_depois: 49 }).massa_status).toBe(0); // −2 %
    expect(calc({ massa_recip1_depois: 51.5, massa_recip2_depois: 51.5 }).massa_status).toBe(0); // +3 %
  });

  it("trocar um lim_* muda o status", () => {
    const casos: Array<[string, number, string]> = [
      ["lim_cap6085_visc_135_max_cp", 900, "visc_135_status"],
      ["lim_cap6085_visc_150_max_cp", 700, "visc_150_status"],
      ["lim_cap6085_visc_177_max_cp", 400, "visc_177_status"],
      ["lim_cap6085_pen_max_dmm", 50, "pen_status"],
      ["lim_cap6085_pa_min_c", 70, "pa_status"],
      ["lim_cap6085_rec_elastica_min_pct", 95, "rec_el_status"],
      ["lim_cap6085_fulgor_min_c", 250, "fulgor_status"],
      ["lim_cap6085_separacao_fase_max_c", 1, "sep_fase_status"],
      ["lim_cap6085_pen_retida_min_pct", 70, "pen_retida_status"],
      ["lim_cap6085_rec_elastica_retida_min_pct", 99, "rec_el_retida_status"],
      ["lim_cap6085_perda_massa_max_pct", 0.1, "massa_status"],
    ];
    for (const [lim, v, out] of casos) expect(calc({}, { ...LIMS, [lim]: v })[out], lim).toBe(0);
  });

  it("fe15_status só do que foi ensaiado (DECISÃO-62)", () => {
    expect(calc({ fulgor_leitura_termometro: 200 }).fe15_status).toBe(0);
    expect(calc({ fulgor_leitura_termometro: 200, massa_recip1_antes: null }).fe15_status).toBe(0);
    expect(calc({ massa_recip1_antes: null }).massa_status).toBeNull();
    const parcial = calc({ massa_recip1_antes: null });
    expect(parcial.fe15_status).toBe(1);
    expect(parcial.fe15_avaliados).toBe(11);
    expect(calc().fe15_avaliados).toBe(12);
    const r = calcular(FE15_CAP_POLIMERO_6085, completo);
    for (const o of TODOS) expect(r[o], o).toBeNull();
    expect(r.fe15_avaliados).toBe(0);
  });

  it("fe15_avaliados fica logo depois de fe15_status em outputs_principais", () => {
    const o = FE15_CAP_POLIMERO_6085.outputs_principais!;
    expect(o[o.indexOf("fe15_status") + 1]).toBe("fe15_avaliados");
  });
});

describe("FE15 — lookup via getSpec / FICHA_CATALOG", () => {
  it("FICHA_CATALOG tem FE15 registrado", () => {
    expect(FICHA_CATALOG.FE15).toBe(FE15_CAP_POLIMERO_6085);
  });

  it("getSpec('FE15') retorna a spec (case-insensitive)", () => {
    expect(getSpec("FE15")).toBe(FE15_CAP_POLIMERO_6085);
    expect(getSpec("fe15")).toBe(FE15_CAP_POLIMERO_6085);
  });
});

describe("FE15 — regras de validação (range checks)", () => {
  it("pen_r1 dentro da faixa não gera inconsistência", () => {
    const result = validar(FE15_CAP_POLIMERO_6085, { pen_r1: 56 });
    expect(result.filter((r) => r.campo === "pen_r1")).toHaveLength(0);
  });

  it("pen_r1 = 200 (fora da faixa) gera alerta", () => {
    const result = validar(FE15_CAP_POLIMERO_6085, { pen_r1: 200 });
    const alerts = result.filter((r) => r.campo === "pen_r1");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severidade).toBe("alerta");
  });
});
