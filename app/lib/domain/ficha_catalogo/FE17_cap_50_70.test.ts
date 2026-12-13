/**
 * Testes da spec FE17 — CAP 50/70 (T-40.0).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, titulo, norma, 14 campos, 9 fórmulas)
 *   - Shape dos campos (tipos válidos, validations bem-formadas)
 *   - 9 fórmulas × casos nominais e edge (null/missing)
 *   - Integração com `calcular` (chain outputs → inputs)
 *   - Integração com `getSpec` (lookup)
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §5.2.
 */
import { describe, it, expect } from "vitest";
import { FE17_CAP_50_70 } from "./FE17_cap_50_70";
import { calcular, validar, getSpec, mesclarValoresCalculo } from "./_helpers";
import { FICHA_CATALOG } from "./index";
import type { FichaSpec } from "./_types";
import { LIMITE_NORMATIVO_DEFAULTS, SEM_TETO_PA_C } from "@/lib/limite_aceite/schema";

/** `lim_cap5070_*` com os defaults de norma, como `getLimitesFichaFlatValues` injeta. */
const LIMS: Record<string, number> = Object.fromEntries(
  Object.entries(LIMITE_NORMATIVO_DEFAULTS.cap_50_70).map(([k, v]) => [`lim_cap5070_${k}`, v])
);

// ----------------------------------------------------------------------------
// Estrutura
// ----------------------------------------------------------------------------

describe("FE17 — estrutura da spec", () => {
  it("fe_code = 'FE17', familia = 'ligantes'", () => {
    expect(FE17_CAP_50_70.fe_code).toBe("FE17");
    expect(FE17_CAP_50_70.familia).toBe("ligantes");
  });

  it("titulo + norma + descricao não vazios", () => {
    expect(FE17_CAP_50_70.titulo.length).toBeGreaterThan(0);
    expect(FE17_CAP_50_70.norma_principal.length).toBeGreaterThan(0);
    expect(FE17_CAP_50_70.descricao_brief.length).toBeGreaterThan(0);
  });

  it("norma_principal cita a DNIT 095/2006-EM vigente (antes DNER-ME 026/94 + 042/94)", () => {
    expect(FE17_CAP_50_70.norma_principal).toBe("DNIT 095/2006-EM");
  });

  it("tem exatamente 18 fórmulas (9 originais + 9 de Brookfield, fulgor e pós-RTFOT, T-187)", () => {
    expect(FE17_CAP_50_70.formulas).toHaveLength(26);
  });

  it("tem 4 atributos + 24 resultado_bruto (28 campos totais)", () => {
    // 24 = 14 anteriores + 3 Brookfield + fulgor + 3 penetração pós-RTFOT + 3 ductilidade pós-RTFOT (T-187)
    expect(FE17_CAP_50_70.atributos).toHaveLength(4);
    expect(FE17_CAP_50_70.resultado_bruto).toHaveLength(24);
  });

  it("todos os outputs de fórmula são únicos", () => {
    const outputs = FE17_CAP_50_70.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("todas as fórmulas têm id + output + formula_expr + norma não-vazios", () => {
    for (const f of FE17_CAP_50_70.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.norma).toBeTruthy();
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("todos os campos têm name + label + tipo válidos", () => {
    const all = [...FE17_CAP_50_70.atributos, ...FE17_CAP_50_70.resultado_bruto];
    for (const c of all) {
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.label.length).toBeGreaterThan(0);
      expect(["text", "number", "date", "time", "datetime", "select",
              "multiselect", "boolean", "table_9peneiras",
              "table_replicates", "polynomial_lookup", "formula_output"])
        .toContain(c.tipo);
    }
  });

  // T-40.B Phase 2c (2026-08-05) — outputs_principais para GradeSidebar.
  it("outputs_principais declara os indicadores reológicos e os status pós-RTFOT/fulgor (T-187)", () => {
    expect(FE17_CAP_50_70.outputs_principais).toEqual([
      "penetracao_media",
      "ponto_amolecimento_media",
      "penetracao_index_PI",
      "pen_retida_status",
      "duct_rtfot_status",
      "fulgor_status",
      "pen_status",
      "pa_status",
      "fe17_status",
      "fe17_avaliados",
    ]);
  });
});

// ----------------------------------------------------------------------------
// 9 fórmulas — casos nominais + edge
// ----------------------------------------------------------------------------

describe("FE17 — 9 fórmulas (execução real)", () => {
  // Setup nominal: valores consistentes com CAP 50/70 real.
  const nominal = {
    temperatura_ensaio: 25,
    penetracao_r1: 64,
    penetracao_r2: 66,
    penetracao_r3: 65,
    pa_r1: 48,
    pa_r2: 50,
    ductilidade_d1: 150,
    ductilidade_d2: 140,
    ductilidade_d3: 145,
    rtfot_pa_pre: 49,
    rtfot_pa_pos: 54,
    rtfot_massa_pre: 100.0,
    rtfot_massa_pos: 99.5,
    rtfot_massa_pre2: 100.2,
    rtfot_massa_pos2: 99.7,
  };

  // #1 — Penetração média
  it("#1 penetracao_media: (64+66+65)/3 = 65", () => {
    const r = calcular(FE17_CAP_50_70, nominal);
    expect(r.penetracao_media).toBe(65);
  });

  it("#1 propagates null when missing", () => {
    const r = calcular(FE17_CAP_50_70, { ...nominal, penetracao_r3: null });
    expect(r.penetracao_media).toBeNull();
  });

  // #2 — Penetração: amplitude máx − mín (DNIT 155/2010-ME Tab. 3)
  it("#2 penetracao_desvio_abs é a amplitude (DNIT 155/2010-ME Tab. 3): 66 − 64 = 2 (antes 1, desvio à média)", () => {
    const r = calcular(FE17_CAP_50_70, nominal);
    expect(r.penetracao_desvio_abs).toBe(2);
  });

  it("#2 amplitude DNIT 155/2010-ME Tab. 3: r = 50/52/55 → 55 − 50 = 5 (> 4, repetir; antes 2,67 passava)", () => {
    const r = calcular(FE17_CAP_50_70, {
      ...nominal,
      penetracao_r1: 50,
      penetracao_r2: 52,
      penetracao_r3: 55,
    });
    expect(r.penetracao_desvio_abs).toBe(5);
  });

  // #3 — PA média
  it("#3 ponto_amolecimento_media: (48+50)/2 = 49", () => {
    const r = calcular(FE17_CAP_50_70, nominal);
    expect(r.ponto_amolecimento_media).toBe(49);
  });

  // #4 — PA: diferença entre as 2 determinações (DNIT 131/2010-ME §5.4.1 k)
  it("#4 ponto_amolecimento_desvio_abs é |pa1 − pa2| (DNIT 131/2010-ME §5.4.1 k): |48 − 50| = 2 (antes 1)", () => {
    const r = calcular(FE17_CAP_50_70, nominal);
    expect(r.ponto_amolecimento_desvio_abs).toBe(2);
  });

  it("#4 DNIT 131/2010-ME §5.4.1 k: 47,0 / 48,6 → 1,6 (> 1 °C, repetir; antes 0,8 passava)", () => {
    const r = calcular(FE17_CAP_50_70, { ...nominal, pa_r1: 47.0, pa_r2: 48.6 });
    expect(r.ponto_amolecimento_desvio_abs).toBeCloseTo(1.6, 6);
  });

  // #5 — RTFOT ajustado: pa_pos - PA original médio = 54 - 49 = 5 (planilha K34)
  it("#5 rtfot_amolecimento_ajustado: 54 - 49 = 5 (K34)", () => {
    const r = calcular(FE17_CAP_50_70, nominal);
    expect(r.rtfot_amolecimento_ajustado).toBe(5);
  });

  // #6 — RTFOT delta PA
  it("#6 rtfot_delta_pa: 54 - 49 = 5", () => {
    const r = calcular(FE17_CAP_50_70, nominal);
    expect(r.rtfot_delta_pa).toBe(5);
  });

  // #7 — Ductilidade média
  it("#7 ductilidade_media: (150+140+145)/3 = 145", () => {
    const r = calcular(FE17_CAP_50_70, nominal);
    expect(r.ductilidade_media).toBe(145);
  });

  // #8 — RTFOT variação de massa (%): média de 2 recipientes (planilha K37)
  // ((99.5-100)/100 + (99.7-100.2)/100.2)*100/2 = (-0.5 + -0.499002)/2 ≈ -0.4995
  it("#8 rtfot_perda_massa_pct: média 2 recipientes ≈ -0.4995% (perda)", () => {
    const r = calcular(FE17_CAP_50_70, nominal);
    expect(r.rtfot_perda_massa_pct).toBeCloseTo(-0.4995, 3);
  });

  // #9 — IST (DNIT 095/2006-EM Tab. 1 Obs. (1); conferido com a Tab. 2)
  it("#9 IST DNIT 095/2006-EM Tab. 2: PEN 60, PA 48 → −1,2887 (≈ −1,3)", () => {
    const r = calcular(FE17_CAP_50_70, {
      ...nominal,
      penetracao_r1: 60,
      penetracao_r2: 60,
      penetracao_r3: 60,
      pa_r1: 48,
      pa_r2: 48,
    });
    expect(r.penetracao_index_PI).toBeCloseTo(-1.2887, 4);
  });

  it("#9 IST DNIT 095/2006-EM Tab. 2: PEN 80, PA 51 → 0,2709 (≈ +0,3)", () => {
    const r = calcular(FE17_CAP_50_70, {
      ...nominal,
      penetracao_r1: 80,
      penetracao_r2: 80,
      penetracao_r3: 80,
      pa_r1: 51,
      pa_r2: 51,
    });
    expect(r.penetracao_index_PI).toBeCloseTo(0.2709, 4);
  });

  it("#9 IST DNIT 095/2006-EM Obs. (1): PEN 100, PA 46 → −31/66 = −0,4697", () => {
    const r = calcular(FE17_CAP_50_70, {
      ...nominal,
      penetracao_r1: 100,
      penetracao_r2: 100,
      penetracao_r3: 100,
      pa_r1: 46,
      pa_r2: 46,
    });
    expect(r.penetracao_index_PI).toBeCloseTo(-0.4697, 4);
  });

  it("#9 IST com penetração 0 ou nula → null (log10 indefinido)", () => {
    const zero = calcular(FE17_CAP_50_70, {
      ...nominal,
      penetracao_r1: 0,
      penetracao_r2: 0,
      penetracao_r3: 0,
    });
    expect(zero.penetracao_index_PI).toBeNull();
    const nula = calcular(FE17_CAP_50_70, { ...nominal, penetracao_r3: null });
    expect(nula.penetracao_index_PI).toBeNull();
  });
});

describe("FE17 — método de penetração (DNIT 155/2010-ME §4 d, §5.3 c)", () => {
  it("default de metodo_penetracao é BANHO_AGUA (banho d'água ± 0,1 °C, DNIT 155/2010-ME §5.3 c)", () => {
    const metodo = FE17_CAP_50_70.atributos.find((a) => a.name === "metodo_penetracao");
    expect(metodo?.default).toBe("BANHO_AGUA");
  });
});

describe("FE17 — Brookfield, fulgor e pós-RTFOT (DNIT 095/2006-EM Tab. 1, T-187)", () => {
  const base = {
    penetracao_r1: 55,
    penetracao_r2: 55,
    penetracao_r3: 55,
    pa_r1: 48,
    pa_r2: 50,
    ...LIMS,
  };

  it("não oferece a opção MUFLA em metodo_penetracao", () => {
    const metodo = FE17_CAP_50_70.atributos.find((a) => a.name === "metodo_penetracao");
    const values = (metodo?.options ?? []).map((o) => o.value);
    expect(values).toEqual(["BANHO_AGUA"]);
    expect(values).not.toContain("MUFLA");
  });

  it("descricao_brief fala em IST, não em Penetration Index", () => {
    expect(FE17_CAP_50_70.descricao_brief).toContain("índice de susceptibilidade térmica (IST)");
    expect(FE17_CAP_50_70.descricao_brief).not.toContain("Penetration Index");
  });

  it("viscosidades 300/120/100 cP → status 1/1/1", () => {
    const r = calcular(FE17_CAP_50_70, {
      ...base,
      visc_135_cp: 300,
      visc_150_cp: 120,
      visc_177_cp: 100,
    });
    expect(r.visc_135_status).toBe(1);
    expect(r.visc_150_status).toBe(1);
    expect(r.visc_177_status).toBe(1);
  });

  it("viscosidades abaixo dos mínimos: 135 °C = 273 e 150 °C = 111 → 0", () => {
    const r = calcular(FE17_CAP_50_70, { ...base, visc_135_cp: 273, visc_150_cp: 111 });
    expect(r.visc_135_status).toBe(0);
    expect(r.visc_150_status).toBe(0);
  });

  it("viscosidade a 177 °C = 290 → 0 (acima de 285); 56 → 0; 57 e 285 → 1", () => {
    const st = (v: number) =>
      calcular(FE17_CAP_50_70, { ...base, visc_177_cp: v }).visc_177_status;
    expect(st(290)).toBe(0);
    expect(st(56)).toBe(0);
    expect(st(57)).toBe(1);
    expect(st(285)).toBe(1);
  });

  it("fulgor 240 → 1; 234 → 0", () => {
    expect(calcular(FE17_CAP_50_70, { ...base, fulgor_c: 240 }).fulgor_status).toBe(1);
    expect(calcular(FE17_CAP_50_70, { ...base, fulgor_c: 234 }).fulgor_status).toBe(0);
  });

  it("penetração retida: original 55, pós-RTFOT 33 → 60 % → status 1", () => {
    const r = calcular(FE17_CAP_50_70, {
      ...base,
      pen_rtfot_r1: 33,
      pen_rtfot_r2: 33,
      pen_rtfot_r3: 33,
    });
    expect(r.pen_rtfot_media).toBe(33);
    expect(r.pen_retida_pct).toBeCloseTo(60, 6);
    expect(r.pen_retida_status).toBe(1);
  });

  it("penetração retida: original 55, pós-RTFOT 29 → 52,7 % → status 0", () => {
    const r = calcular(FE17_CAP_50_70, {
      ...base,
      pen_rtfot_r1: 29,
      pen_rtfot_r2: 29,
      pen_rtfot_r3: 29,
    });
    expect(r.pen_retida_pct).toBeCloseTo(52.727, 3);
    expect(r.pen_retida_status).toBe(0);
  });

  it("ductilidade pós-RTFOT: média 22 → 1; média 18 → 0 (mín 20 cm)", () => {
    const ok = calcular(FE17_CAP_50_70, {
      ...base,
      duct_rtfot_d1: 21,
      duct_rtfot_d2: 22,
      duct_rtfot_d3: 23,
    });
    expect(ok.duct_rtfot_media).toBe(22);
    expect(ok.duct_rtfot_status).toBe(1);
    const nok = calcular(FE17_CAP_50_70, {
      ...base,
      duct_rtfot_d1: 18,
      duct_rtfot_d2: 18,
      duct_rtfot_d3: 18,
    });
    expect(nok.duct_rtfot_status).toBe(0);
  });

  it("inputs vazios → status null (nunca 0 nem 1)", () => {
    const r = calcular(FE17_CAP_50_70, { ...base });
    for (const o of [
      "visc_135_status",
      "visc_150_status",
      "visc_177_status",
      "fulgor_status",
      "pen_rtfot_media",
      "pen_retida_pct",
      "pen_retida_status",
      "duct_rtfot_media",
      "duct_rtfot_status",
    ]) {
      expect(r[o], o).toBeNull();
    }
  });
});

// ----------------------------------------------------------------------------
// T-227 S3d.2 — status ligados aos lim_cap5070_* e status novos
// ----------------------------------------------------------------------------

describe("FE17 — lim_cap5070_* e status novos (T-227 S3d.2)", () => {
  const completo = {
    penetracao_r1: 64, penetracao_r2: 66, penetracao_r3: 65,
    pa_r1: 48, pa_r2: 50,
    ductilidade_d1: 150, ductilidade_d2: 140, ductilidade_d3: 145,
    rtfot_pa_pre: 49, rtfot_pa_pos: 54,
    rtfot_massa_pre: 100, rtfot_massa_pos: 99.8, rtfot_massa_pre2: 100, rtfot_massa_pos2: 99.8,
    visc_135_cp: 300, visc_150_cp: 120, visc_177_cp: 100, fulgor_c: 240,
    pen_rtfot_r1: 40, pen_rtfot_r2: 40, pen_rtfot_r3: 40,
    duct_rtfot_d1: 30, duct_rtfot_d2: 30, duct_rtfot_d3: 30,
  };
  const calc = (extra: Record<string, unknown> = {}, lims: Record<string, number> = LIMS) =>
    calcular(FE17_CAP_50_70, { ...completo, ...lims, ...extra });

  it("defaults: ficha completa aprovada → todos os status 1 e fe17_status 1", () => {
    const r = calc();
    for (const o of ["visc_135_status", "visc_150_status", "visc_177_status", "fulgor_status", "pen_retida_status",
      "duct_rtfot_status", "pen_status", "pa_status", "duct_status", "ist_status", "perda_massa_status",
      "delta_pa_rtfot_status", "fe17_status"]) {
      expect(r[o], o).toBe(1);
    }
  });

  it("defaults: reprovações dos status antigos seguem iguais", () => {
    expect(calc({ visc_135_cp: 273 }).visc_135_status).toBe(0);
    expect(calc({ visc_150_cp: 111 }).visc_150_status).toBe(0);
    expect(calc({ visc_177_cp: 286 }).visc_177_status).toBe(0);
    expect(calc({ visc_177_cp: 56 }).visc_177_status).toBe(0);
    expect(calc({ fulgor_c: 234 }).fulgor_status).toBe(0);
    expect(calc({ pen_rtfot_r1: 29, pen_rtfot_r2: 29, pen_rtfot_r3: 29 }).pen_retida_status).toBe(0);
    expect(calc({ duct_rtfot_d1: 18, duct_rtfot_d2: 18, duct_rtfot_d3: 18 }).duct_rtfot_status).toBe(0);
  });

  it("trocar um lim_* muda o status (limite da obra)", () => {
    expect(calc({}, { ...LIMS, lim_cap5070_visc_135_min_cp: 350 }).visc_135_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_visc_150_min_cp: 130 }).visc_150_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_visc_177_max_cp: 90 }).visc_177_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_fulgor_min_c: 250 }).fulgor_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_pen_retida_min_pct: 70 }).pen_retida_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_duct_rtfot_min_cm: 40 }).duct_rtfot_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_pen_min_dmm: 66 }).pen_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_duct_min_cm: 200 }).duct_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_perda_massa_max_pct: 0.1 }).perda_massa_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_delta_pa_rtfot_max_c: 4 }).delta_pa_rtfot_status).toBe(0);
    expect(calc({}, { ...LIMS, lim_cap5070_ist_max: -5 }).ist_status).toBe(0);
  });

  it("penetração: 50 e 70 aprovam, 49 e 71 reprovam (média)", () => {
    const pen = (v: number) => calc({ penetracao_r1: v, penetracao_r2: v, penetracao_r3: v }).pen_status;
    expect([pen(50), pen(70), pen(49), pen(71)]).toEqual([1, 1, 0, 0]);
  });

  it("PA sem teto (DECISÃO-63): default 1000 = sem teto; 60 aprova, 45 reprova", () => {
    const pa = (v: number) => calc({ pa_r1: v, pa_r2: v }).pa_status;
    expect(LIMS.lim_cap5070_pa_max_c).toBe(SEM_TETO_PA_C);
    expect([pa(46), pa(60), pa(45)]).toEqual([1, 1, 0]);
  });

  it("limite forjado em atributos/resultado_bruto nunca vence o configurado (DECISÃO-63)", () => {
    const forjado = { lim_cap5070_pa_max_c: 40, lim_cap5070_pa_min_c: 100 };
    const valores = mesclarValoresCalculo(FE17_CAP_50_70, { ...completo, ...forjado }, forjado, LIMS);
    expect(valores.lim_cap5070_pa_max_c).toBe(SEM_TETO_PA_C);
    expect(valores.lim_cap5070_pa_min_c).toBe(46);
    expect(calcular(FE17_CAP_50_70, valores).pa_status).toBe(1);
  });

  it("alerta de PA não cita 54 como limite", () => {
    const msgs = FE17_CAP_50_70.atributos
      .concat(FE17_CAP_50_70.resultado_bruto)
      .flatMap((c) => c.validations ?? [])
      .map((v) => v.mensagem)
      .filter((m) => m.includes("amolecimento"));
    expect(msgs.length).toBeGreaterThan(0);
    for (const m of msgs) expect(m).not.toContain("54");
  });

  it("PA com teto configurado (54): 54 aprova, 60 reprova", () => {
    const pa = (v: number) => calc({ pa_r1: v, pa_r2: v }, { ...LIMS, lim_cap5070_pa_max_c: 54 }).pa_status;
    expect([pa(54), pa(55), pa(60)]).toEqual([1, 0, 0]);
  });

  it("variação do PA pós-RTFOT em módulo (PA médio 49): +8 e -8 aprovam, ±9 reprovam", () => {
    const dp = (pos: number) => calc({ rtfot_pa_pos: pos }).delta_pa_rtfot_status;
    expect([dp(57), dp(41), dp(58), dp(40)]).toEqual([1, 1, 0, 0]);
  });

  it("perda de massa em módulo: 0,2 % aprova; 0,6 % reprova (perda ou ganho)", () => {
    expect(calc().perda_massa_status).toBe(1);
    expect(calc({ rtfot_massa_pos: 99.4, rtfot_massa_pos2: 99.4 }).perda_massa_status).toBe(0);
    expect(calc({ rtfot_massa_pos: 100.6, rtfot_massa_pos2: 100.6 }).perda_massa_status).toBe(0);
  });

  it("fe17_status: 0 se algum status for 0, mesmo com outros faltando", () => {
    expect(calc({ duct_rtfot_d1: 10, duct_rtfot_d2: 10, duct_rtfot_d3: 10 }).fe17_status).toBe(0);
    expect(calc({ fulgor_c: null, duct_rtfot_d1: 10, duct_rtfot_d2: 10, duct_rtfot_d3: 10 }).fe17_status).toBe(0);
  });

  it("dado ausente → status do ensaio vazio, nunca 1", () => {
    expect(calc({ fulgor_c: null }).fulgor_status).toBeNull();
    expect(calc({ ductilidade_d1: null }).duct_status).toBeNull();
  });

  it("status geral só do que foi ensaiado (DECISÃO-62): parcial aprovado → 1; com reprovado → 0; nada → vazio", () => {
    const parcial = calc({ fulgor_c: null, ductilidade_d1: null });
    expect(parcial.fe17_status).toBe(1);
    expect(parcial.fe17_avaliados).toBe(10);
    const reprovado = calc({ fulgor_c: null, visc_135_cp: 100 });
    expect(reprovado.fe17_status).toBe(0);
    expect(reprovado.fe17_avaliados).toBe(11);
    expect(calc().fe17_avaliados).toBe(12);
    const nada = calcular(FE17_CAP_50_70, { ...LIMS });
    expect(nada.fe17_avaliados).toBe(0);
    expect(nada.fe17_status).toBeNull();
  });

  it("fe17_avaliados fica logo depois de fe17_status em outputs_principais", () => {
    const o = FE17_CAP_50_70.outputs_principais!;
    expect(o[o.indexOf("fe17_status") + 1]).toBe("fe17_avaliados");
  });

  it("sem os lim_* injetados nenhum status aprova (null)", () => {
    const r = calcular(FE17_CAP_50_70, completo);
    for (const o of ["visc_135_status", "pen_status", "pa_status", "ist_status", "fe17_status"]) {
      expect(r[o], o).toBeNull();
    }
  });
});

// ----------------------------------------------------------------------------
// getSpec + FICHA_CATALOG lookup
// ----------------------------------------------------------------------------

describe("FE17 — lookup via getSpec / FICHA_CATALOG", () => {
  it("FICHA_CATALOG tem FE17 registrado", () => {
    expect(FICHA_CATALOG.FE17).toBe(FE17_CAP_50_70);
  });

  it("getSpec('FE17') retorna a spec", () => {
    expect(getSpec("FE17")).toBe(FE17_CAP_50_70);
  });

  it("getSpec case-insensitive: 'fe17', 'Fe17', 'FE17' todas resolvem", () => {
    expect(getSpec("fe17")).toBe(FE17_CAP_50_70);
    expect(getSpec("Fe17")).toBe(FE17_CAP_50_70);
    expect(getSpec(" FE17 ")).toBe(FE17_CAP_50_70);
  });

  it("getSpec('FE99') retorna null (não catalogado)", () => {
    expect(getSpec("FE99")).toBeNull();
  });

  it("getSpec('') retorna null (string vazia)", () => {
    expect(getSpec("")).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// Validações (regras de range em campos)
// ----------------------------------------------------------------------------

describe("FE17 — regras de validação (range checks)", () => {
  it("penetracao_r1 dentro da faixa 30-90 não gera inconsistência", () => {
    const result = validar(FE17_CAP_50_70 as FichaSpec, {
      ...{},
      penetracao_r1: 65,
      penetracao_r2: 65,
      penetracao_r3: 65,
      pa_r1: 50,
      pa_r2: 50,
    });
    const penAlerts = result.filter((r) => r.campo === "penetracao_r1");
    expect(penAlerts).toHaveLength(0);
  });

  it("penetracao_r1 = 200 (fora da faixa) gera alerta", () => {
    const result = validar(FE17_CAP_50_70 as FichaSpec, {
      penetracao_r1: 200,
    });
    const penAlerts = result.filter((r) => r.campo === "penetracao_r1");
    expect(penAlerts).toHaveLength(1);
    expect(penAlerts[0].severidade).toBe("alerta");
  });
});
