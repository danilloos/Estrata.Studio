/**
 * Testes da spec FE20 — Teor de Ligante, Granulometria e Marshall (T-40.NN.3).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, titulo, norma, 141 fórmulas, 4 variantes)
 *   - Aba Teor de Ligante (10 fórmulas): branching MUFLA/ROTAREX + delta/classificação
 *   - Aba Granulometria (54 fórmulas): 12 passantes + 12 passantes de projeto +
 *     24 limites da faixa de trabalho + stats + status faixa (T-187)
 *   - Aba Marshall (20 fórmulas): 3 CPs densidade_bulk + estabilidade/fluxo stats
 *   - Aba Rice + Volumetria (15 fórmulas): Vv, VAM, PBF, GC
 *   - Aba ISC (25 fórmulas): classificações + status global + índices
 *   - **Variantes wiring** (4 faixas DNIT 031/2024-ES Tab. 1 + merge field-level)
 *   - Integração chain (TL → MS → VOL → ISC)
 *   - T-187: Gse/Pba/Pbe e F/A (DNIT 449/2024-PRO), absorção e Gmb do grupo,
 *     estabilidade corrigida E' = f·E, espessura, alerta Vv ≥ 10 %
 *   - getSpec / FICHA_CATALOG lookup
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §5.3
 * Normas: DNER-ME 053/94, ASTM D6307, ASTM D2041, ASTM D2726, ASTM D6927.
 */
import { describe, it, expect } from "vitest";
import { FE20_TEOR_GRANUL_MARSHALL } from "./FE20_teor_granul_marshall";
import { buildFieldSchema, calcular, getSpec, validar } from "./_helpers";
import { tryEvaluate } from "./_safe_eval";
import { avaliarNumero, limitesDe } from "./_faixas";
import { FICHA_CATALOG, isCatalogedDeep, listFeCodes } from "./index";
import { LIMITE_NORMATIVO_DEFAULTS } from "@/lib/limite_aceite/schema";

// ----------------------------------------------------------------------------
// Fixtures — CBUQ típico faixa B DNIT 095/2006-ES, dosagem 5% CAP-50/70
// ----------------------------------------------------------------------------
//
// Cenário: lote CBUQ aprovado em todos os contratos R1+R3+R4+R7:
//   - Teor ligante 5.0% (projeto 5.0%, delta 0%)
//   - Granulometria faixa B (passante #4 60%, #200 5%)
//   - Marshall: 3 CPs idênticos, estabilidade 12 kN, fluxo 3 mm, Gmb 2.250
//   - Rice: Gmm 2.370 → Vv 5.06% (ótimo 4-6), VAM 19.34%, PBF 73.79%, GC 94.94%
//
// Cálculos auxiliares (fórmulas pós-revisão 2026-08-15):
//   Gmb_i = massa_ar / (massa_ssd - massa_submersa) = 1125/500 = 2.250 (D2726)
//   Vv    = (Gmm - Gmb_media) / Gmm * 100 = 0.120/2.370*100 = 5.0633%
//   VAM   = 100 - (100-5)*Gmb_media/2.650 = 100 - 80.6604 = 19.3396% (E39)
//   PBF   = (VAM - Vv) / VAM * 100 = 14.2763/19.3396*100 = 73.7926%
//   GC    = Gmb_media/Gmb_projeto*100 = 2.250/2.370*100 = 94.9367%

const nominalTL = {
  metodo_teor: "MUFLA",
  tl_m14: 2000,
  tl_m16: 1900,
  tl_agua: 0,
  tl_filer: 0,
  tl_m20: 0,
  tl_fator_corr_rotarex: 1.0,
  teor_projeto: 5.0,
  // Fixture com Vv binder 4-6% (configuração de obra; o default normativo
  // da DNIT 031/2024-ES Tab. 4 é 3-5% em todas as camadas) — o nominal
  // Vv 5.06% é aprovado em binder (rolamento exigiria 3-5%).
  camada: "binder",
  // A2: TMN da faixa B-19 (antes "12.5", incoerente com a faixa abaixo).
  tmn_mm: "19",
  // T-187: faixa da DNIT 031/2024-ES Tab. 1 que limita a faixa de trabalho.
  faixa_granulometrica: "B_19",
};

// T-40.B Phase 2a: nominalGR e nominalMS agora usam nested shape (table_9peneiras
// e table_replicates). A projection layer em _helpers.ts restaura aliases flat
// (gr_peneira_*, ms_cp*_*), então as fórmulas e assertions de output continuam idênticos.
//
// T-187: série da DNIT 031/2024-ES Tab. 1 (12 peneiras, 1" a nº 200).
// Curva de projeto B-19 (passante): 100/95/80/68/56/49/36/26/19/13/8/5.
// Mistura (passante): 100/94/82/66/55/50/37/25/18/12/9/5 — dentro da faixa
// de trabalho (projeto ± Tab. 3, limitada pela faixa B-19) em todas as peneiras.
const RETIDA_PROJETO_B19 = {
  "1": 0,
  "3_4": 5,
  "1_2": 20,
  "3_8": 32,
  "1_4": 44,
  "4": 51,
  "8": 64,
  "16": 74,
  "30": 81,
  "50": 87,
  "100": 92,
  "200": 95,
};

const nominalGR = {
  gr_tabela: {
    retida_acumulada: {
      "1": 0,
      "3_4": 6,
      "1_2": 18,
      "3_8": 34,
      "1_4": 45,
      "4": 50,
      "8": 63,
      "16": 75,
      "30": 82,
      "50": 88,
      "100": 91,
      "200": 95,
    },
  },
  gr_projeto: { retida_acumulada: RETIDA_PROJETO_B19 },
};

const nominalMS = {
  ms_cp_tabela: {
    values: {
      cp1: {
        estabilidade: 12,
        fluxo: 3,
        massa_ar: 1125,
        massa_submersa: 625,
        massa_ssd: 1125,
      },
      cp2: {
        estabilidade: 12,
        fluxo: 3,
        massa_ar: 1125,
        massa_submersa: 625,
        massa_ssd: 1125,
      },
      cp3: {
        estabilidade: 12,
        fluxo: 3,
        massa_ar: 1125,
        massa_submersa: 625,
        massa_ssd: 1125,
      },
    },
  },
};

const nominalRice = {
  rice_gmm: 2.37,
  // T-187: GC do CP moldado = Gmb / Gmb de projeto. 2,370 mantém o GC nominal
  // em 94,94 % (mesmos números dos testes anteriores, antes calculado sobre o Gmm).
  gmb_projeto: 2.37,
  rice_gmb_referencia: 2.25,
  ms_volume_cp: 508,
  gs_agregado: 2.65,
  // T-187: Gb do ligante (DNIT 449/2024-PRO §4.3) — entra no Gse/Pbe/F/A.
  gb_ligante: 1.02,
};

// T-91: gates configuráveis (limite_aceite) injetados como fixture — são os
// literais hardcoded antes de T-91 (Vv binder 4–6 %, VAM decrescente com o
// Vv). Desde T-182 os defaults normativos são outros (DNIT 031/2024-ES Tab. 4:
// Vv 3–5 % em todas as camadas; Tab. 5: VAM crescente com o Vv — ver
// lib/limite_aceite/schema.ts); aqui valem como configuração de obra de teste.
const nominalLimites = {
  lim_vol_vv_rolamento_min: 3,
  lim_vol_vv_rolamento_max: 5,
  lim_vol_vv_binder_min: 4,
  lim_vol_vv_binder_max: 6,
  lim_vol_pbf_min: 65,
  lim_vol_pbf_max: 75,
  lim_vol_vam_tnm_9_5_vv3: 16,
  lim_vol_vam_tnm_9_5_vv4: 15,
  lim_vol_vam_tnm_9_5_vv5: 14,
  lim_vol_vam_tnm_12_5_vv3: 15,
  lim_vol_vam_tnm_12_5_vv4: 14,
  lim_vol_vam_tnm_12_5_vv5: 13,
  lim_vol_vam_tnm_19_vv3: 14,
  lim_vol_vam_tnm_19_vv4: 13,
  lim_vol_vam_tnm_19_vv5: 12,
  lim_vol_vam_tnm_25_vv3: 13,
  lim_vol_vam_tnm_25_vv4: 12,
  lim_vol_vam_tnm_25_vv5: 11,
  lim_tl_tolerancia_pct: 0.3,
  lim_vol_gc_min: 92,
  lim_vol_gc_max: 100,
  // T-187: RT mínima configurável (DNIT 031/2024-ES Tab. 4; política do cliente, asfalto 10).
  lim_rt_min_mpa: 0.65,
  // T-227 S3a.3: defaults de norma dos 9 gates configuráveis (0122).
  lim_filer_betume_min: 0.6,
  lim_filer_betume_max: 1.6,
  lim_ms_absorcao_max_pct: 2,
  lim_ms_espessura_min_mm: 61,
  lim_ms_espessura_max_mm: 66,
  lim_ms_estab_min_kn: 4.903,
  lim_ms_fluxo_min_mm: 2,
  lim_ms_fluxo_max_mm: 4,
  lim_gmb_grupo_max: 0.02,
  // T-227 S3a.7: tolerância da faixa de trabalho (DNIT 031/2024-ES Tab. 3).
  lim_gr_ft_tol_1: 7, lim_gr_ft_tol_3_4: 7, lim_gr_ft_tol_1_2: 7, lim_gr_ft_tol_3_8: 7, lim_gr_ft_tol_1_4: 7,
  lim_gr_ft_tol_4: 5, lim_gr_ft_tol_8: 5, lim_gr_ft_tol_16: 5, lim_gr_ft_tol_30: 5,
  lim_gr_ft_tol_50: 4, lim_gr_ft_tol_100: 3, lim_gr_ft_tol_200: 2,
};

// A4: o status global agora exige RT (rt_status). 0,70 MPa >= lim_rt_min_mpa 0,65.
const nominalRT = {
  rt_tabela: {
    values: {
      cp4: { rt_mpa: 0.7 },
      cp5: { rt_mpa: 0.7 },
      cp6: { rt_mpa: 0.7 },
    },
  },
};

// Fixture completo — usado na maioria dos testes
const nominal = {
  ...nominalLimites,
  ...nominalTL,
  ...nominalGR,
  ...nominalMS,
  ...nominalRT,
  ...nominalRice,
};

// ----------------------------------------------------------------------------
// Helpers para override nested (T-40.B Phase 2a)
// ----------------------------------------------------------------------------
//
// Antes do refactor, testes faziam `{ ...nominal, ms_cp1_estabilidade: 10 }`.
// Agora os valores estão nested: ms_cp_tabela.values.cp1.estabilidade.
// Helpers below preservam a ergonomia do spread mantendo o shape correto.

function withMS<T extends {
  ms_cp_tabela?: { values?: Record<string, Record<string, number | null>> };
}>(
  base: T,
  overrides: Record<string, Record<string, number | null>>
): T {
  const current = base.ms_cp_tabela?.values ?? {};
  return {
    ...base,
    ms_cp_tabela: {
      values: Object.fromEntries(
        Object.keys(current).concat(
          Object.keys(overrides).filter((k) => !(k in current))
        ).map((col) => [
          col,
          {
            ...(current[col] ?? {}),
            ...(overrides[col] ?? {}),
          },
        ])
      ),
    },
  };
}

function withGR<T extends {
  gr_tabela?: { retida_acumulada?: Record<string, number | null> };
}>(
  base: T,
  overrides: Record<string, number | null>
): T {
  return {
    ...base,
    gr_tabela: {
      retida_acumulada: {
        ...(base.gr_tabela?.retida_acumulada ?? {}),
        ...overrides,
      },
    },
  };
}

// ----------------------------------------------------------------------------
// Estrutura da spec
// ----------------------------------------------------------------------------

// T-187: série de peneiras da DNIT 031/2024-ES Tab. 1 (1" a nº 200; 1 ½" fora).
const SERIE_031 = ["1", "3_4", "1_2", "3_8", "1_4", "4", "8", "16", "30", "50", "100", "200"];

describe("FE20 — estrutura da spec", () => {
  it("fe_code = 'FE20', familia = 'misturas_asfalticas'", () => {
    expect(FE20_TEOR_GRANUL_MARSHALL.fe_code).toBe("FE20");
    expect(FE20_TEOR_GRANUL_MARSHALL.familia).toBe("misturas_asfalticas");
  });

  it("titulo + norma + descricao não vazios", () => {
    expect(FE20_TEOR_GRANUL_MARSHALL.titulo.length).toBeGreaterThan(0);
    expect(FE20_TEOR_GRANUL_MARSHALL.norma_principal.length).toBeGreaterThan(0);
    expect(FE20_TEOR_GRANUL_MARSHALL.descricao_brief.length).toBeGreaterThan(0);
  });

  it("norma_principal cita as normas vigentes (T-182: DNIT 158/412/447/428/449/031 + ASTM D6307)", () => {
    const norma = FE20_TEOR_GRANUL_MARSHALL.norma_principal;
    expect(norma).toContain("DNIT 158/2011-ME");
    expect(norma).toContain("ASTM D6307");
    expect(norma).toContain("DNIT 412/2025-ME");
    expect(norma).toContain("DNIT 447/2024-ME");
    expect(norma).toContain("DNIT 428/2022-ME");
    expect(norma).toContain("DNIT 449/2024-PRO");
    expect(norma).toContain("DNIT 031/2024-ES");
    expect(norma).not.toContain("DNER-ME 053"); // vai para nota (norma anterior)
  });

  it("tem exatamente 141 fórmulas (12 TL + 54 GR + 33 MS + 18 RICE+VOL + 24 ISC)", () => {
    // 2026-08-15 pós-decisões: +2 TL (fíler/betume), +2 MS (RT CPs 4-6),
    // -1 ISC (isc_marshall_rigidez removida por duplicar #44).
    // T-187: +3 VOL (Gse/Pba/Pbe), +11 MS (estabilidade corrigida e
    // espessura por CP, absorção por CP + status, Gmb do grupo).
    // T-187 (Task 11): série DNIT 031 Tab. 1 — 9 → 12 passantes (+3), 12
    // passantes da curva de projeto e 24 limites da faixa de trabalho (+36).
    expect(FE20_TEOR_GRANUL_MARSHALL.formulas).toHaveLength(141);
  });

  it("regras_r inclui R1, R3, R4, R5, R7 (5 regras — mais que qualquer outra FE Wave 1)", () => {
    expect(FE20_TEOR_GRANUL_MARSHALL.regras_r).toEqual(
      expect.arrayContaining(["R1", "R3", "R4", "R5", "R7"])
    );
    expect(FE20_TEOR_GRANUL_MARSHALL.regras_r.length).toBeGreaterThanOrEqual(5);
  });

  it("todos os outputs de fórmula são únicos", () => {
    const outputs = FE20_TEOR_GRANUL_MARSHALL.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("todas as fórmulas têm id + output + formula_expr + vars + norma não-vazios", () => {
    for (const f of FE20_TEOR_GRANUL_MARSHALL.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.norma).toBeTruthy();
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("todos os campos (atributos + resultado_bruto) têm name + label + tipo válidos", () => {
    const all = [
      ...FE20_TEOR_GRANUL_MARSHALL.atributos,
      ...FE20_TEOR_GRANUL_MARSHALL.resultado_bruto,
    ];
    expect(all.length).toBeGreaterThanOrEqual(15);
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

  it("atributos incluem 9 campos header (+camada e tmn_mm)", () => {
    const names = FE20_TEOR_GRANUL_MARSHALL.atributos.map((c) => c.name);
    expect(names).toContain("usina");
    expect(names).toContain("placa");
    expect(names).toContain("ligante");
    expect(names).toContain("metodo_teor");
    expect(names).toContain("faixa_granulometrica");
    expect(names).toContain("teor_projeto");
    expect(names).toContain("temperatura_ensaio");
    expect(names).toContain("camada");
    expect(names).toContain("tmn_mm");
    expect(FE20_TEOR_GRANUL_MARSHALL.atributos.filter((a) => !a.oculto).length).toBe(9);
  });

  it("defaults sensatos: teor_projeto=5, temperatura_ensaio=60, metodo_teor=SOXHLET (T-187)", () => {
    const find = (name: string) =>
      FE20_TEOR_GRANUL_MARSHALL.atributos.find((c) => c.name === name);
    expect(find("teor_projeto")?.default).toBe(5);
    expect(find("temperatura_ensaio")?.default).toBe(60);
    expect(find("metodo_teor")?.default).toBe("SOXHLET");
  });

  it("metodo_teor select tem options MUFLA + ROTAREX", () => {
    const metodo = FE20_TEOR_GRANUL_MARSHALL.atributos.find(
      (c) => c.name === "metodo_teor"
    );
    expect(metodo?.tipo).toBe("select");
    const values = metodo?.options?.map((o) => o.value);
    expect(values).toContain("MUFLA");
    expect(values).toContain("ROTAREX");
  });

  it("metodo_teor oferece SOXHLET (DNIT 158/2011-ME) e marca ROTAREX como fichas antigas (T-187)", () => {
    const metodo = FE20_TEOR_GRANUL_MARSHALL.atributos.find(
      (c) => c.name === "metodo_teor"
    );
    const opt = (v: string) => metodo?.options?.find((o) => o.value === v);
    expect(opt("SOXHLET")?.label).toBe("Soxhlet (DNIT 158/2011-ME)");
    expect(opt("ROTAREX")?.tooltip).toBe("fichas antigas / DNER-ME 053/94");
  });

  it("resultado_bruto contém 6 inputs TL + 9 GR + 12 MS + 3 Rice = 30 campos", () => {
    const names = FE20_TEOR_GRANUL_MARSHALL.resultado_bruto.map((c) => c.name);
    // TL inputs
    expect(names).toContain("tl_m14");
    expect(names).toContain("tl_m16");
    expect(names).toContain("tl_agua");
    expect(names).toContain("tl_filer");
    expect(names).toContain("tl_m20");
    expect(names).toContain("tl_fator_corr_rotarex");
    // T-40.B Phase 2a: GR e MS agora são table types (gr_tabela, ms_cp_tabela).
    // Aliases flat são gerados pela projection layer, não por campos na spec.
    expect(names).toContain("gr_tabela");
    expect(names).toContain("ms_cp_tabela");
    // Rice
    expect(names).toContain("rice_gmm");
    expect(names).toContain("rice_gmb_referencia");
    expect(names).toContain("gmb_projeto");
    expect(names).not.toContain("rice_densidade_projeto_kgm3");
    expect(names).toContain("ms_volume_cp");
  });

  it("resultado_bruto tem exatamente 16 campos (6 TL + 2 GR + 1 MS + 1 RT + 6 Rice/Gsb/Gb)", () => {
    // T-40.B Phase 2a: antes 30 flat (6 TL + 9 GR + 12 MS + 3 Rice).
    // 2026-08-15: 13 (6 TL + gr_tabela + ms_cp_tabela + rt_tabela CPs 4-6
    // + 3 Rice + gs_agregado).
    // T-99: 14 (+rice_densidade_projeto_kgm3). T-187: troca por gmb_projeto (14)
    // e +gb_ligante (15). T-187 (Task 11): +gr_projeto (16).
    expect(FE20_TEOR_GRANUL_MARSHALL.resultado_bruto.length).toBe(16);
  });

  it("gb_ligante: Gb do ligante 0,95–1,10, 3 casas, default 1,02, obrigatório, após gs_agregado (T-187)", () => {
    const rb = FE20_TEOR_GRANUL_MARSHALL.resultado_bruto;
    const i = rb.findIndex((c) => c.name === "gb_ligante");
    expect(i).toBe(rb.findIndex((c) => c.name === "gs_agregado") + 1);
    const gb = rb[i];
    expect(gb.label).toBe("Gb — densidade do ligante");
    expect(gb.tipo).toBe("number");
    expect(gb.required).toBe(true);
    expect(gb.min).toBe(0.95);
    expect(gb.max).toBe(1.1);
    expect(gb.decimals).toBe(3);
    expect(gb.default).toBe(1.02);
    expect(gb.tooltip).toBe(
      "DNIT 449/2024-PRO §4.3; densidade do CAP pela DNER-ME 193/96"
    );
  });

  it("gr_tabela tem a série da DNIT 031/2024-ES Tab. 1 (12 rows) e aliasPrefix=gr_peneira (T-187)", () => {
    const grTabela = FE20_TEOR_GRANUL_MARSHALL.resultado_bruto.find(
      (c) => c.name === "gr_tabela"
    );
    expect(grTabela?.tipo).toBe("table_9peneiras");
    expect(grTabela?.tableConfig?.rows).toEqual(SERIE_031);
    expect(grTabela?.tableConfig?.aliasPrefix).toBe("gr_peneira");
  });

  it("gr_projeto: curva de projeto table_9peneiras obrigatória, mesmas 12 rows, aliasPrefix=gr_proj (T-187)", () => {
    const rb = FE20_TEOR_GRANUL_MARSHALL.resultado_bruto;
    const i = rb.findIndex((c) => c.name === "gr_projeto");
    expect(i).toBe(rb.findIndex((c) => c.name === "gr_tabela") + 1);
    const proj = rb[i];
    expect(proj.tipo).toBe("table_9peneiras");
    expect(proj.required).toBe(true);
    expect(proj.label).toContain("Curva de projeto");
    expect(proj.tableConfig?.rows).toEqual(SERIE_031);
    expect(proj.tableConfig?.aliasPrefix).toBe("gr_proj");
    // O componente e o schema zod só editam "retida acumulada": sem sourceField
    // próprio, gr_proj_{row} é a % retida acumulada de projeto.
    expect(proj.tableConfig?.sourceField).toBeUndefined();
    expect((proj.tooltip ?? "").length).toBeLessThanOrEqual(120);
  });

  it("ms_cp_tabela tem tableConfig com 3 cols × 7 rows e aliasPrefix=ms (T-187: +espessura_mm, +fator_f)", () => {
    const msTabela = FE20_TEOR_GRANUL_MARSHALL.resultado_bruto.find(
      (c) => c.name === "ms_cp_tabela"
    );
    expect(msTabela?.tipo).toBe("table_replicates");
    expect(msTabela?.tableConfig?.cols).toEqual(["cp1", "cp2", "cp3"]);
    expect(msTabela?.tableConfig?.rows).toEqual([
      "estabilidade",
      "fluxo",
      "massa_ar",
      "massa_submersa",
      "massa_ssd",
      "espessura_mm",
      "fator_f",
    ]);
    expect(msTabela?.tableConfig?.aliasPrefix).toBe("ms");
    expect((msTabela?.tooltip ?? "").length).toBeLessThanOrEqual(120);
    expect(msTabela?.tooltip_long).toContain("Tab. A1");
  });

  it("variantes = 4 faixas da DNIT 031/2024-ES Tab. 1 (T-187, Ruling R3-4)", () => {
    expect(FE20_TEOR_GRANUL_MARSHALL.variantes).toBeDefined();
    expect(FE20_TEOR_GRANUL_MARSHALL.variantes?.map((v) => [v.code, v.label])).toEqual([
      ["a_25", "Faixa A-25 (DNIT 031/2024-ES)"],
      ["b_19", "Faixa B-19"],
      ["c_12_5", "Faixa C-12,5"],
      ["d_9_5", "Faixa D-9,5"],
    ]);
  });

  it("faixa_granulometrica base lista as 4 faixas com default B_19 (T-187)", () => {
    const faixa = FE20_TEOR_GRANUL_MARSHALL.atributos.find(
      (c) => c.name === "faixa_granulometrica"
    );
    expect(faixa?.tipo).toBe("select");
    expect(faixa?.default).toBe("B_19");
    expect(faixa?.options?.map((o) => o.value)).toEqual(["A_25", "B_19", "C_12_5", "D_9_5"]);
  });

  it("cada variante faz override apenas de atributos (não formulas/resultado_bruto)", () => {
    for (const v of FE20_TEOR_GRANUL_MARSHALL.variantes ?? []) {
      expect(v.code.length).toBeGreaterThan(0);
      expect(v.label.length).toBeGreaterThan(0);
      expect(v.overrides.atributos).toBeDefined();
      expect(v.overrides.atributos?.length).toBeGreaterThan(0);
      // Fórmulas compartilhadas entre variantes — override de formulas não usado
      expect(v.overrides.formulas).toBeUndefined();
    }
  });

  it("nenhuma fórmula do FE20 segue marcada como [DEDUZID*]", () => {
    const deduzidas = FE20_TEOR_GRANUL_MARSHALL.formulas.filter((f) =>
      f.nota?.includes("[DEDUZID")
    );
    // Pós-revisão 2026-08-15: gr_status_faixa, ms_cp*_densidade_bulk,
    // ms_status_estabilidade e vol_vam saíram de [DEDUZIDA] (confirmadas
    // por conferência). Revisão normativa 2026-08-29 fechou os 4
    // últimos: verificado no texto da DNIT 031/2024-ES que ela NÃO
    // estabelece critério de fluência (Tabela 4 cobre Vv/RBV/VAM/F-A/RT/
    // DUI/Estabilidade) e que o teor é controlado por ±0,3% contra o teor
    // de PROJETO, não por faixa absoluta — logo os 4 viraram indicador
    // interno. Também corrigida a atribuição à "DNIT 095/2006-ES", que é
    // EM (especificação do CAP puro), não a ES da mistura.
    expect(deduzidas).toEqual([]);
  });

  it("scores/índices internos do FE20 documentados como indicador interno, sem tag [DEDUZIDA]", () => {
    const internos = [
      "FE20_tl_perda_classificacao",
      "FE20_tl_razao_umidade_seco",
      "FE20_ms_razao_estabilidade_fluxo",
      "FE20_isc_indice_qualidade",
      "FE20_isc_status_geral",
      "FE20_isc_marshall_score",
      "FE20_isc_volumetria_score",
      "FE20_isc_estabilidade_especifica",
      "FE20_isc_teor_proximidade_pct",
      "FE20_isc_classificacao_final",
      // Revisão normativa 2026-08-29 — fluência e faixas de teor:
      "FE20_tl_teor_classificacao",
      "FE20_ms_status_fluxo",
      "FE20_isc_fluxo_classificacao",
      "FE20_isc_teor_classificacao",
    ];
    for (const id of internos) {
      const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.id === id);
      expect(f).toBeDefined();
      expect(f?.nota?.includes("[DEDUZID")).toBe(false);
      expect(f?.norma).toBe("indicador interno (não normativo)");
    }
  });

  // T-40.B Phase 2c (2026-08-05) — outputs_principais para GradeSidebar.
  it("outputs_principais declara 3 indicadores de aceitação (T-40.B Phase 2c)", () => {
    expect(FE20_TEOR_GRANUL_MARSHALL.outputs_principais).toEqual([
      "ms_status_estabilidade",
      "vol_vam",
      "isc_status_contrato_global",
    ]);
  });
});

// ----------------------------------------------------------------------------
// ABA TEOR DE LIGANTE (10 fórmulas #1-10)
// ----------------------------------------------------------------------------

describe("FE20 — Aba Teor de Ligante (10 fórmulas #1-10) — branch MUFLA", () => {
  it("tl_teor_bruto MUFLA = (m14-m16)/m14*100 - agua - filer = 5.0%", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_teor_bruto).toBeCloseTo(5.0, 5);
  });

  it("tl_teor_corrigido = teor_bruto - m20 = 5.0 - 0 = 5.0%", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_teor_corrigido).toBeCloseTo(5.0, 5);
  });

  it("tl_delta_projeto = corrigido - projeto = 5.0 - 5.0 = 0", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_delta_projeto).toBeCloseTo(0, 5);
  });

  it("tl_status_contrato = abs(0) <= 0.5 ? 1 : 0 = 1 (R7)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_status_contrato).toBe(1);
  });

  it("tl_teor_classificacao = 4<=5<=7 ? 1 : 0 = 1 [DEDUZIDA]", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_teor_classificacao).toBe(1);
  });

  it("tl_massa_perda_pct = (2000-1900)/2000*100 = 5.0", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_massa_perda_pct).toBeCloseTo(5.0, 5);
  });

  it("tl_perda_classificacao = 3<=5<=8 ? 1 : 0 = 1 [indicador interno]", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_perda_classificacao).toBe(1);
  });

  it("tl_razao_umidade_seco = 0 (agua=0)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_razao_umidade_seco).toBeCloseTo(0, 5);
  });

  it("tl_teor_status_global = contrato(1) && classifica(1) = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_teor_status_global).toBe(1);
  });

  it("tl_valida = m14>0 && m16>0 && m14>=m16 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.tl_valida).toBe(1);
  });
});

describe("FE20 — Aba TL: branch ROTAREX", () => {
  const rotarex = { ...nominal, metodo_teor: "ROTAREX" };

  it("tl_teor_bruto ROTAREX = perda*fator_corr = 5.0*1.0 = 5.0%", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, rotarex);
    expect(r.tl_teor_bruto).toBeCloseTo(5.0, 5);
  });

  it("tl_teor_bruto ROTAREX com fator 1.1 = 5.5%", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      metodo_teor: "ROTAREX",
      tl_fator_corr_rotarex: 1.1,
    });
    expect(r.tl_teor_bruto).toBeCloseTo(5.5, 5);
  });

  it("ROTAREX e MUFLA com mesma perda e fator 1.0 dão teor igual (5.0%)", () => {
    const rMufla = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    const rRotarex = calcular(FE20_TEOR_GRANUL_MARSHALL, rotarex);
    expect(rMufla.tl_teor_bruto).toBeCloseTo(rRotarex.tl_teor_bruto as number, 5);
  });
});

describe("FE20 — revisão final T-187: SOXHLET (padrão) sem fator; fator só para ROTAREX", () => {
  const semFator = { ...nominal, tl_fator_corr_rotarex: null };

  it("SOXHLET sem fator salvo → teor calculado (5,0 %) e propaga a teor corrigido, Gse e status", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...semFator, metodo_teor: "SOXHLET" });
    expect(r.tl_teor_bruto).toBeCloseTo(5.0, 5);
    expect(r.tl_teor_corrigido).toBeCloseTo(5.0, 5);
    expect(r.tl_status_contrato).not.toBeNull();
  });

  it("SOXHLET ignora fator preenchido (fator 1,1 → continua 5,0 %)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      metodo_teor: "SOXHLET",
      tl_fator_corr_rotarex: 1.1,
    });
    expect(r.tl_teor_bruto).toBeCloseTo(5.0, 5);
  });

  it("ROTAREX sem fator salvo → usa 1 (5,0 %)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...semFator, metodo_teor: "ROTAREX" });
    expect(r.tl_teor_bruto).toBeCloseTo(5.0, 5);
  });

  it("MUFLA sem fator salvo → inalterado (5,0 %)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...semFator, metodo_teor: "MUFLA" });
    expect(r.tl_teor_bruto).toBeCloseTo(5.0, 5);
  });

  it("label/tooltip do fator e do método dizem que o fator é só para ROTAREX", () => {
    const campos = [...FE20_TEOR_GRANUL_MARSHALL.atributos, ...FE20_TEOR_GRANUL_MARSHALL.resultado_bruto];
    const fator = campos.find((c) => c.name === "tl_fator_corr_rotarex");
    expect(fator?.tooltip).toContain("só para ROTAREX");
    const metodo = campos.find((c) => c.name === "metodo_teor");
    expect(metodo?.tooltip).toContain("fator só para ROTAREX");
    expect(metodo?.tooltip?.length ?? 0).toBeLessThanOrEqual(120);
    expect(fator?.tooltip?.length ?? 0).toBeLessThanOrEqual(120);
  });
});

describe("FE20 — Aba TL: edges", () => {
  it("tl_teor_bruto MUFLA com agua=1 filer=0.5 = 5 - 1 - 0.5 = 3.5%", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      tl_agua: 1,
      tl_filer: 0.5,
    });
    expect(r.tl_teor_bruto).toBeCloseTo(3.5, 5);
  });

  it("tl_teor_corrigido aplica m20 (correção 0.5 → 4.5%)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      tl_m20: 0.5,
    });
    expect(r.tl_teor_corrigido).toBeCloseTo(4.5, 5);
  });

  it("tl_status_contrato = 0 quando delta > 0.5 (teor 6.0 vs projeto 5.0)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      tl_m14: 2000,
      tl_m16: 1880, // perda 120 → 6.0%
    });
    expect(r.tl_teor_bruto).toBeCloseTo(6.0, 5);
    expect(r.tl_delta_projeto).toBeCloseTo(1.0, 5);
    expect(r.tl_status_contrato).toBe(0);
  });

  it("tl_teor_classificacao = 0 quando teor < 4% (fora faixa típica)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      tl_m14: 2000,
      tl_m16: 1950, // perda 50 → 2.5%
    });
    expect(r.tl_teor_corrigido).toBeCloseTo(2.5, 5);
    expect(r.tl_teor_classificacao).toBe(0);
  });

  it("tl_valida = 0 quando m14 < m16 (input inconsistente)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      tl_m14: 1900,
      tl_m16: 2000,
    });
    expect(r.tl_valida).toBe(0);
  });

  it("tl_teor_bruto = null quando tl_m14 = null (propagação)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      tl_m14: null,
    });
    expect(r.tl_teor_bruto).toBeNull();
    expect(r.tl_teor_corrigido).toBeNull();
    expect(r.tl_delta_projeto).toBeNull();
  });

  it("divisão por zero não ocorre quando m14=0 (null propagation)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      tl_m14: 0,
    });
    // (m14-m16)/m14*100 com m14=0 → divisão por zero → null em tryEvaluate
    expect(r.tl_teor_bruto).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// ABA GRANULOMETRIA (15 fórmulas #11-25)
// ----------------------------------------------------------------------------

describe("FE20 — Aba Granulometria: % passante por peneira (12 fórmulas, DNIT 031/2024-ES Tab. 1)", () => {
  const expected = [
    { pen: "1", passante: 100 },
    { pen: "3_4", passante: 94 },
    { pen: "1_2", passante: 82 },
    { pen: "3_8", passante: 66 },
    { pen: "1_4", passante: 55 },
    { pen: "4", passante: 50 },
    { pen: "8", passante: 37 },
    { pen: "16", passante: 25 },
    { pen: "30", passante: 18 },
    { pen: "50", passante: 12 },
    { pen: "100", passante: 9 },
    { pen: "200", passante: 5 },
  ];

  it("só existem gr_passando_* das 12 peneiras da Tab. 1 (5/8\", nº 10, 40 e 80 saíram)", () => {
    const outs = FE20_TEOR_GRANUL_MARSHALL.formulas
      .map((f) => f.output)
      .filter((o) => o.startsWith("gr_passando_"));
    expect(outs).toEqual(SERIE_031.map((r) => `gr_passando_${r}`));
  });

  for (const { pen, passante } of expected) {
    it(`gr_passando_${pen} = 100 - ${passante === 100 ? 0 : 100 - passante} = ${passante}%`, () => {
      const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
      expect(r[`gr_passando_${pen}`]).toBeCloseTo(passante, 5);
    });
  }
});

describe("FE20 — Aba GR: estatísticas + aliases (6 fórmulas #20-25)", () => {
  it("gr_passante_max = 100 (peneira 1\")", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.gr_passante_max).toBeCloseTo(100, 5);
  });

  it("gr_passante_min = 5 (peneira #200)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.gr_passante_min).toBeCloseTo(5, 5);
  });

  it("gr_passante_range = 100 - 5 = 95", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.gr_passante_range).toBeCloseTo(95, 5);
  });

  it("gr_pct_material_fino = gr_passando_200 = 5", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.gr_pct_material_fino).toBeCloseTo(5, 5);
  });

  it("gr_pct_agregado_graudo = 100 - gr_passando_4 = 100 - 50 = 50", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.gr_pct_agregado_graudo).toBeCloseTo(50, 5);
  });

  it("gr_status_faixa = 1 (mistura dentro da faixa de trabalho nas 12 peneiras)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.gr_status_faixa).toBe(1);
  });
});

describe("FE20 — Aba GR: edges", () => {
  it("gr_status_faixa = 0 quando passante_4 > teto da faixa de trabalho (49 + 5 = 54)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withGR(nominal, {
      "4": 30, // passante = 70 → fora de [44, 54]
    }));
    expect(r.gr_passando_4).toBeCloseTo(70, 5);
    expect(r.gr_status_faixa).toBe(0);
  });

  it("gr_status_faixa = 0 quando passante_200 > teto da faixa de trabalho (5 + 2 = 7)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withGR(nominal, {
      "200": 90, // passante = 10 → fora de [3, 7]
    }));
    expect(r.gr_passando_200).toBeCloseTo(10, 5);
    expect(r.gr_status_faixa).toBe(0);
  });

  it("gr_passando_* = null quando peneira_* = null (propagação)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withGR(nominal, {
      "4": null,
    }));
    expect(r.gr_passando_4).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// ABA MARSHALL (20 fórmulas #26-45)
// ----------------------------------------------------------------------------

describe("FE20 — Aba Marshall: densidade_bulk por CP (3 fórmulas #26-28) [DEDUZIDA ASTM D2726]", () => {
  const cps = [1, 2, 3];
  for (const i of cps) {
    it(`ms_cp${i}_densidade_bulk = massa_ar/(massa_ar-massa_submersa) = 1125/500 = 2.250`, () => {
      const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
      expect(r[`ms_cp${i}_densidade_bulk`]).toBeCloseTo(2.25, 5);
    });
  }
});

describe("FE20 — Aba MS: estatísticas estabilidade (5 fórmulas #29-33)", () => {
  it("ms_estabilidade_media = (12+12+12)/3 = 12 kN", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_estabilidade_media).toBeCloseTo(12, 5);
  });

  it("ms_estabilidade_min = 12 kN", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_estabilidade_min).toBeCloseTo(12, 5);
  });

  it("ms_estabilidade_max = 12 kN", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_estabilidade_max).toBeCloseTo(12, 5);
  });

  it("ms_estabilidade_range = max - min = 0 (CPs idênticos)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_estabilidade_range).toBeCloseTo(0, 5);
  });

  it("ms_estabilidade_desvio_pct = range/media*100 = 0%", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_estabilidade_desvio_pct).toBeCloseTo(0, 5);
  });

  it("estabilidade média com 3 CPs diferentes (10, 12, 14) = 12", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { estabilidade: 10 },
      cp2: { estabilidade: 12 },
      cp3: { estabilidade: 14 },
    }));
    expect(r.ms_estabilidade_media).toBeCloseTo(12, 5);
    expect(r.ms_estabilidade_min).toBeCloseTo(10, 5);
    expect(r.ms_estabilidade_max).toBeCloseTo(14, 5);
    expect(r.ms_estabilidade_range).toBeCloseTo(4, 5);
  });
});

describe("FE20 — Aba MS: estatísticas fluxo (4 fórmulas #34-37)", () => {
  it("ms_fluxo_media = 3 mm", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_fluxo_media).toBeCloseTo(3, 5);
  });

  it("ms_fluxo_min = 3 mm", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_fluxo_min).toBeCloseTo(3, 5);
  });

  it("ms_fluxo_max = 3 mm", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_fluxo_max).toBeCloseTo(3, 5);
  });

  it("ms_fluxo_range = 0 (CPs idênticos)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_fluxo_range).toBeCloseTo(0, 5);
  });
});

describe("FE20 — Aba MS: estatísticas densidade_bulk (4 fórmulas #38-41)", () => {
  it("ms_densidade_bulk_media = 2.250 g/cm³ (chain CP1-CP3)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_densidade_bulk_media).toBeCloseTo(2.25, 5);
  });

  it("ms_densidade_bulk_min = 2.250", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_densidade_bulk_min).toBeCloseTo(2.25, 5);
  });

  it("ms_densidade_bulk_max = 2.250", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_densidade_bulk_max).toBeCloseTo(2.25, 5);
  });

  it("ms_densidade_bulk_range = 0 (CPs idênticos)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_densidade_bulk_range).toBeCloseTo(0, 5);
  });
});

describe("FE20 — Aba MS: status + razões + valida (4 fórmulas #42-45) [DEDUZIDOS]", () => {
  it("ms_status_estabilidade = 12 >= 9 ? 1 : 0 = 1 (R7)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_status_estabilidade).toBe(1);
  });

  it("ms_status_fluxo = 2<=3<=4 ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_status_fluxo).toBe(1);
  });

  it("ms_razao_estabilidade_fluxo = 12/3 = 4 kN/mm", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_razao_estabilidade_fluxo).toBeCloseTo(4, 5);
  });

  it("ms_valida_global = 1 (todas médias > 0)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_valida_global).toBe(1);
  });
});

describe("FE20 — Aba MS: edges", () => {
  it("ms_status_estabilidade = 0 quando min individual < 4.9 kN (reprovado)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { estabilidade: 4 },
      cp2: { estabilidade: 4 },
      cp3: { estabilidade: 4 },
    }));
    expect(r.ms_estabilidade_media).toBeCloseTo(4, 5);
    expect(r.ms_status_estabilidade).toBe(0);
  });

  it("ms_status_fluxo = 0 quando fluxo fora de [2,4]", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { fluxo: 5 },
      cp2: { fluxo: 5 },
      cp3: { fluxo: 5 },
    }));
    expect(r.ms_fluxo_media).toBeCloseTo(5, 5);
    expect(r.ms_status_fluxo).toBe(0);
  });

  it("ms_cp1_densidade_bulk = null quando massa_ar = null", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { massa_ar: null },
    }));
    expect(r.ms_cp1_densidade_bulk).toBeNull();
    // média propaga null
    expect(r.ms_densidade_bulk_media).toBeNull();
  });

  it("ms_cp1_densidade_bulk = null quando massa_ssd == massa_submersa (divisão zero)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { massa_ssd: 500, massa_submersa: 500 },
    }));
    // 1125/(500-500) = div/0 → null
    expect(r.ms_cp1_densidade_bulk).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// ABA RICE + VOLUMETRIA (15 fórmulas #46-60)
// ----------------------------------------------------------------------------

describe("FE20 — Aba Rice + Volumetria: Rice base (2 fórmulas #46-47)", () => {
  it("rice_densidade_maxima_kgm3 = 2.370 * 0.9971 * 1000 = 2363.127 kg/m³ (DNIT 427/2020-ME Eq. 2)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.rice_densidade_maxima_kgm3).toBeCloseTo(2363.127, 2);
  });

  it("rice_faixa_gmm_valida = 2.0<=2.370<=2.8 ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.rice_faixa_gmm_valida).toBe(1);
  });
});

describe("FE20 — Aba VOL: Vv + VAM + PBF + GC (4 fórmulas #48-51)", () => {
  it("vol_vv = (Gmm-Gmb)/Gmm*100 = (2.370-2.250)/2.370*100 = 5.0633% (R1)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_vv).toBeCloseTo(5.0633, 3);
  });

  it("vol_vam = 100 - (100-5)*Gmb/2.650 = 100 - 80.6604 = 19.3396% (planilha E39)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_vam).toBeCloseTo(19.3396, 3);
  });

  it("vol_pbf = (VAM-Vv)/VAM*100 = 14.2763/19.3396*100 = 73.8191%", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_pbf).toBeCloseTo(73.8191, 3);
  });

  it("vol_grau_compactacao = Gmb/Gmb_projeto*100 = 2.250/2.370*100 = 94.9367% (R4)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_grau_compactacao).toBeCloseTo(94.9367, 3);
  });
});

describe("FE20 — Aba VOL: status + classificações (9 fórmulas #52-60)", () => {
  it("vol_status_vv = 3<=5.06<=7 ? 1 : 0 = 1 (R3)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_status_vv).toBe(1);
  });

  it("vol_status_vam = 15.09>=13 ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_status_vam).toBe(1);
  });

  it("vol_status_pbf = 65<=66.46<=78 ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_status_pbf).toBe(1);
  });

  it("vol_status_gc = 92<=94.94<=100 ? 1 : 0 = 1 (R4)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_status_gc).toBe(1);
  });

  it("rice_status_correlacao = Gmm(2.370) > Gmb(2.250) ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.rice_status_correlacao).toBe(1);
  });

  it("vol_classificacao = 4<=5.06<=6 ? 1 : 0 = 1 (faixa ótima)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_classificacao).toBe(1);
  });

  it("rice_gmm_kgm3_status = 2363.127 ∈ [2400,2600] ? 1 : 0 = 0 (abaixo)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.rice_gmm_kgm3_status).toBe(0);
  });

  it("vol_vv_faixa_qualitativa = 4<=5.06<=6 ? 1 : 0 = 1 (ótimo)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_vv_faixa_qualitativa).toBe(1);
  });

  it("vol_status_global = vv(1)+vam(1)+pbf(1)+gc(1) todos 1 → 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.vol_status_global).toBe(1);
  });
});

describe("FE20 — Aba VOL: edges", () => {
  it("vol_vv negativo quando Gmm < Gmb (input inconsistente)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      rice_gmm: 2.2, // abaixo de Gmb 2.250
    });
    expect((r.vol_vv as number) < 0).toBe(true);
    expect(r.vol_status_vv).toBe(0);
    expect(r.rice_status_correlacao).toBe(0);
  });

  it("vol_status_vv = 0 quando Vv > 7% (mistura permeável)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      rice_gmm: 2.5, // Vv = (2.5-2.25)/2.5*100 = 10%
    });
    expect(r.vol_vv).toBeCloseTo(10, 1);
    expect(r.vol_status_vv).toBe(0);
  });

  it("vol_status_vam = 0 quando VAM < 13%", () => {
    // Gmb alto → VAM baixo (fórmula E39): massa_ar=1000, ssd=1125, sub=720
    // → Gmb = 1000/405 = 2.469 → VAM = 100 - 95*2.469/2.650 = 11.48% (< 13)
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { massa_ar: 1000, massa_submersa: 720 },
      cp2: { massa_ar: 1000, massa_submersa: 720 },
      cp3: { massa_ar: 1000, massa_submersa: 720 },
    }));
    expect(r.ms_densidade_bulk_media).toBeCloseTo(2.4691, 3);
    expect((r.vol_vam as number) < 13).toBe(true);
    expect(r.vol_status_vam).toBe(0);
  });

  it("vol_status_gc = 0 quando GC < 92% (subcompactado)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      gmb_projeto: 2.6, // GC = 2.250/2.6*100 = 86.5% (<92)
    });
    expect(r.vol_grau_compactacao).toBeCloseTo(86.538, 2);
    expect(r.vol_status_gc).toBe(0);
  });

  it("vol_status_gc = 0 quando GC > 100% (sobrecompactado)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      gmb_projeto: 2.2, // GC = 2.250/2.2*100 = 102.27%
    });
    expect(r.vol_grau_compactacao).toBeCloseTo(102.27, 2);
    expect(r.vol_status_gc).toBe(0);
  });

  it("vol_vv_faixa_qualitativa = 2 (aceitável) quando Vv ∈ [3,7] fora [4,6]", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      rice_gmm: 2.455, // Vv = (2.455-2.250)/2.455*100 ≈ 8.35%
    });
    // Vv > 7 → fora de [3,7] → qualitativa = 3
    expect(r.vol_vv).toBeCloseTo(8.35, 1);
    expect(r.vol_vv_faixa_qualitativa).toBe(3);
  });
});

// ----------------------------------------------------------------------------
// T-187 — GC do CP moldado pela Gmb de projeto (SPECS §Qualidade-Formulas-R3
// §3). Substitui a base configurável T-99 (Gmm | densidade de projeto kg/m³).
// ----------------------------------------------------------------------------

describe("FE20 — T-187: GC do CP moldado = Gmb / gmb_projeto", () => {
  // CPs com massa_ar 1175 / (ssd 1125 − submersa 625) = Gmb 2,350
  const gmb235 = {
    cp1: { massa_ar: 1175, massa_ssd: 1125 },
    cp2: { massa_ar: 1175, massa_ssd: 1125 },
    cp3: { massa_ar: 1175, massa_ssd: 1125 },
  };

  it("Gmb 2,350 / gmb_projeto 2,400 × 100 = 97,92 e status 1 com lim 92–100", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...withMS(nominal, gmb235),
      gmb_projeto: 2.4,
      lim_vol_gc_min: 92,
      lim_vol_gc_max: 100,
    });
    expect(r.ms_densidade_bulk_media).toBeCloseTo(2.35, 5);
    expect(r.vol_grau_compactacao).toBeCloseTo(97.9167, 3);
    expect(r.vol_status_gc).toBe(1);
  });

  it("não depende do Gmm nem de flag de base (rice_gmm irrelevante)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...withMS(nominal, gmb235),
      gmb_projeto: 2.4,
      rice_gmm: 2.45,
      lim_vol_gc_min: 92,
      lim_vol_gc_max: 100,
    });
    expect(r.vol_grau_compactacao).toBeCloseTo(97.9167, 3);
  });

  it("sem gmb_projeto → GC null e status null, nunca 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      gmb_projeto: null,
    });
    expect(r.vol_grau_compactacao).toBeNull();
    expect(r.vol_status_gc).toBeNull();
  });

  it("gmb_projeto é obrigatório (1,5–3,0, 3 casas) e não há campo rice_densidade_projeto_kgm3", () => {
    const campo = FE20_TEOR_GRANUL_MARSHALL.resultado_bruto.find(
      (c) => c.name === "gmb_projeto"
    );
    expect(campo?.required).toBe(true);
    expect(campo?.min).toBe(1.5);
    expect(campo?.max).toBe(3.0);
    expect(campo?.decimals).toBe(3);
    expect(campo?.label).toBe("Gmb de projeto (dosagem)");
    const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find(
      (x) => x.id === "FE20_vol_grau_compactacao"
    );
    expect(f?.formula_expr).toBe("ms_densidade_bulk_media / gmb_projeto * 100");
    expect(JSON.stringify([f?.formula_expr, f?.vars])).not.toMatch(
      /lim_vol_gc_base_projeto|rice_densidade_projeto_kgm3/
    );
  });
});

// ----------------------------------------------------------------------------
// ABA ISC — estatísticas + classificação final (25 fórmulas #61-85)
// ----------------------------------------------------------------------------

describe("FE20 — Aba ISC: classificações (6 fórmulas #61-66) [DEDUZIDAS]", () => {
  it("isc_estabilidade_classificacao = 12>=12 ? 1 : ... = 1 (ótimo)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_estabilidade_classificacao).toBe(1);
  });

  it("isc_fluxo_classificacao = 2<=3<=4 ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_fluxo_classificacao).toBe(1);
  });

  it("isc_vv_classificacao = 4<=5.06<=6 ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_vv_classificacao).toBe(1);
  });

  it("isc_vam_classificacao = 15.09>=14 ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_vam_classificacao).toBe(1);
  });

  it("isc_pbf_classificacao = 65<=66.45<=78 ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_pbf_classificacao).toBe(1);
  });

  it("isc_teor_classificacao = 4.5<=5.0<=6.5 ? 1 : 0 = 1 [DEDUZIDA]", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_teor_classificacao).toBe(1);
  });
});

describe("FE20 — Aba ISC: status global + valida + índices (6 fórmulas #67-72)", () => {
  it("isc_status_contrato_global = tl(1) && est(1) && vv(1) && gc(1) = 1 (R1+R3+R4+R7)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_status_contrato_global).toBe(1);
  });

  it("isc_valida_global = 1 (estabilidade > 0, Vv válido, teor > 0)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_valida_global).toBe(1);
  });

  it("isc_indice_qualidade = 6 (todas 6 classificações = 1)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_indice_qualidade).toBe(6);
  });

  it("isc_status_geral = indice(6)>=5 ? 1 : ... = 1 (aprovado)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_status_geral).toBe(1);
  });

  it("isc_marshall_score = est(1)+fluxo(1)+vv(1)+vam(1) = 4", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_marshall_score).toBe(4);
  });

  it("isc_volumetria_score = vv(1)+vam(1)+pbf(1) = 3", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_volumetria_score).toBe(3);
  });
});

describe("FE20 — Aba ISC: estatísticas auxiliares (5 fórmulas #73-77) [indicador interno]", () => {
  it("isc_estabilidade_especifica = 12/2.250 = 5.333 kN/(g/cm³)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_estabilidade_especifica).toBeCloseTo(5.3333, 3);
  });

  // (isc_marshall_rigidez REMOVIDA 2026-08-15 — duplicava ms_razao_estabilidade_fluxo)

  it("isc_teor_proximidade_pct = 100 - abs(0)*10 = 100 (teor perfeito)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_teor_proximidade_pct).toBeCloseTo(100, 5);
  });

  it("isc_classificacao_final = contrato(1) ? 1 : ... = 1 (classe A)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_classificacao_final).toBe(1);
  });

  it("isc_status_reprovado = valida(1) == 0 ? 1 : 0 = 0", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_status_reprovado).toBe(0);
  });
});

describe("FE20 — Aba ISC: variabilidade + scores auxiliares (8 fórmulas #78-85)", () => {
  it("isc_delta_estabilidade_media_pct = range(0)/media(12)*100 = 0", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_delta_estabilidade_media_pct).toBeCloseTo(0, 5);
  });

  it("isc_delta_fluxo_pct = 0 (CPs idênticos)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_delta_fluxo_pct).toBeCloseTo(0, 5);
  });

  it("isc_delta_densidade_pct = 0 (CPs idênticos)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_delta_densidade_pct).toBeCloseTo(0, 5);
  });

  it("isc_estabilidade_amplitude = range(0)/media(12) = 0 [RENOMEADA]", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_estabilidade_amplitude).toBeCloseTo(0, 5);
  });

  it("isc_estabilidade_status_cv = amplitude(0) <= 0.1 ? 1 : 0 = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_estabilidade_status_cv).toBe(1);
  });

  it("isc_faixa_status = vv(1)+vam(1)+pbf(1)+gc(1) = 4", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_faixa_status).toBe(4);
  });

  it("isc_marshall_global = estabilidade(1)+fluxo(1) = 2", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_marshall_global).toBe(2);
  });

  it("isc_teor_global = contrato(1)+classifica(1) = 2", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.isc_teor_global).toBe(2);
  });
});

describe("FE20 — Aba ISC: edges de classificação", () => {
  it("isc_estabilidade_classificacao = 2 (bom) quando 4.9<=media<8", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { estabilidade: 6 },
      cp2: { estabilidade: 6 },
      cp3: { estabilidade: 6 },
    }));
    expect(r.ms_estabilidade_media).toBeCloseTo(6, 5);
    expect(r.isc_estabilidade_classificacao).toBe(2);
  });

  it("isc_estabilidade_classificacao = 3 (fraco) quando media < 4.9 (contratual)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { estabilidade: 4 },
      cp2: { estabilidade: 4 },
      cp3: { estabilidade: 4 },
    }));
    expect(r.isc_estabilidade_classificacao).toBe(3);
  });

  it("isc_status_contrato_global = 0 quando vol_status_gc = 0 (R4 falhou)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      gmb_projeto: 2.6, // GC < 92
    });
    expect(r.vol_status_gc).toBe(0);
    expect(r.isc_status_contrato_global).toBe(0);
  });

  it("isc_indice_qualidade = 0 quando todas classificações falham", () => {
    // Cenário catastrófico: estabilidade 4, fluxo 1, teor 2, Vv 10
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...withMS(nominal, {
        cp1: { estabilidade: 4, fluxo: 1 },
        cp2: { estabilidade: 4, fluxo: 1 },
        cp3: { estabilidade: 4, fluxo: 1 },
      }),
      tl_m14: 2000,
      tl_m16: 1980, // perda 1% (teor muito baixo)
      rice_gmm: 2.5, // Vv ~10%
    });
    expect(r.isc_estabilidade_classificacao).toBe(3);
    expect(r.isc_fluxo_classificacao).toBe(0);
    expect(r.isc_teor_classificacao).toBe(0);
    expect(r.isc_vv_classificacao).toBe(0);
    expect(r.isc_indice_qualidade).toBeLessThan(3);
    expect(r.isc_classificacao_final).toBe(3);
  });

  it("isc_classificacao_final = 2 (condicional) quando contrato falha mas indice >= 3", () => {
    // Estabilidade OK mas GC falha (R4) — contrato global falha mas qualidade não é catastrófica
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      rice_gmm: 2.455, // Vv ~8.35% → vol_status_vv = 0
    });
    expect(r.vol_status_vv).toBe(0);
    expect(r.isc_status_contrato_global).toBe(0);
    expect(r.isc_classificacao_final).toBe(2);
  });

  it("isc_estabilidade_status_cv = 0 quando variabilidade > 10%", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { estabilidade: 8 },
      cp2: { estabilidade: 12 },
      cp3: { estabilidade: 16 },
    }));
    // range = 8, media = 12 → amplitude = 8/12 = 0.667
    expect(r.isc_estabilidade_amplitude).toBeCloseTo(0.6667, 3);
    expect(r.isc_estabilidade_status_cv).toBe(0);
  });
});

// ----------------------------------------------------------------------------
// VARIANTES WIRING (merge field-level por nome) — T-40.NN.3 NOVO
// ----------------------------------------------------------------------------

// A2 (auditoria fichas fase 0, 2026-11-23): a faixa fixa o TMN (A-25 → 25 mm,
// B-19 → 19, C-12,5 → 12,5, D-9,5 → 9,5). Antes, a variante só fixava
// `faixa_granulometrica` e `tmn_mm` ficava no default "12.5": a faixa B-19
// cobrava o VAM mínimo de 12,5 mm no gate vol_status_vam.
describe("FE20 — TMN coerente com a faixa (A2)", () => {
  const TMN_DA_FAIXA = [
    ["a_25", "A_25", "25"],
    ["b_19", "B_19", "19"],
    ["c_12_5", "C_12_5", "12.5"],
    ["d_9_5", "D_9_5", "9.5"],
  ] as const;

  for (const [code, faixa, tmn] of TMN_DA_FAIXA) {
    it(`variante ${code}: tmn_mm fixo em ${tmn} (faixa ${faixa})`, () => {
      const attr = getSpec("FE20", code)?.atributos.find((c) => c.name === "tmn_mm");
      expect(attr?.options?.map((o) => o.value)).toEqual([tmn]);
      expect(attr?.default).toBe(tmn);
    });
  }

  it("sem variante: default de tmn_mm combina com o default de faixa_granulometrica", () => {
    const attrs = getSpec("FE20")?.atributos ?? [];
    const faixa = attrs.find((c) => c.name === "faixa_granulometrica")?.default;
    const tmn = attrs.find((c) => c.name === "tmn_mm")?.default;
    const esperado = TMN_DA_FAIXA.find(([, f]) => f === faixa)?.[2];
    expect(tmn).toBe(esperado);
  });
});

// A5 (auditoria fichas fase 0, 2026-11-23): limites de FAIXAS_031 e TOLERANCIA_031
// conferidos célula a célula contra o PDF da DNIT 031/2024-ES (Tab. 1 e Tab. 3).
// Digitados à parte do código:
// erro de digitação em qualquer célula quebra aqui.
// Chave da peneira = row da ficha; "-" na Tab. 1 vale 100 (acima do TNM).
describe("FE20 — faixas e tolerâncias contra a DNIT 031/2024-ES (A5)", () => {
  const TAB1: Record<string, Record<string, readonly [number, number]>> = {
    A_25: {
      "1": [90, 100], "3_4": [75, 89], "1_2": [58, 78], "3_8": [48, 71],
      "1_4": [35, 61], "4": [29, 55], "8": [19, 45], "16": [13, 36],
      "30": [9, 28], "50": [5, 21], "100": [2, 14], "200": [1, 7],
    },
    B_19: {
      "1": [100, 100], "3_4": [90, 100], "1_2": [70, 89], "3_8": [55, 82],
      "1_4": [42, 70], "4": [35, 63], "8": [23, 49], "16": [16, 37],
      "30": [10, 28], "50": [6, 20], "100": [4, 13], "200": [2, 8],
    },
    C_12_5: {
      "1": [100, 100], "3_4": [100, 100], "1_2": [90, 100], "3_8": [73, 89],
      "1_4": [53, 78], "4": [44, 72], "8": [28, 58], "16": [17, 45],
      "30": [11, 35], "50": [6, 25], "100": [3, 17], "200": [2, 10],
    },
    D_9_5: {
      "1": [100, 100], "3_4": [100, 100], "1_2": [100, 100], "3_8": [90, 100],
      "1_4": [65, 89], "4": [53, 83], "8": [32, 67], "16": [20, 52],
      "30": [13, 40], "50": [8, 29], "100": [4, 19], "200": [2, 10],
    },
  };
  // Tab. 3 — tolerância ± em p.p.
  const TAB3: Record<string, number> = {
    "1": 7, "3_4": 7, "1_2": 7, "3_8": 7, "1_4": 7,
    "4": 5, "8": 5, "16": 5, "30": 5, "50": 4, "100": 3, "200": 2,
  };
  const formula = (id: string) => {
    const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.id === id);
    if (!f) throw new Error(`fórmula ${id} ausente`);
    return f.formula_expr;
  };

  for (const [faixa, linhas] of Object.entries(TAB1)) {
    it(`faixa ${faixa}: 12 peneiras iguais à Tab. 1`, () => {
      for (const [row, [min, max]] of Object.entries(linhas)) {
        // Projeto no meio do intervalo cai dentro da faixa; para ler o limite da
        // Tab. 1 em si, usa-se projeto muito baixo (piso) e muito alto (teto).
        const piso = tryEvaluate(formula(`FE20_gr_ft_min_${row}`), {
          [`gr_proj_passando_${row}`]: 0,
          [`lim_gr_ft_tol_${row}`]: TAB3[row],
          faixa_granulometrica: faixa,
        });
        const teto = tryEvaluate(formula(`FE20_gr_ft_max_${row}`), {
          [`gr_proj_passando_${row}`]: 200,
          [`lim_gr_ft_tol_${row}`]: TAB3[row],
          faixa_granulometrica: faixa,
        });
        expect([row, piso, teto]).toEqual([row, min, max]);
      }
    });
  }

  it("faixa de trabalho = projeto ± Tab. 3 em cada peneira (projeto no meio da B-19)", () => {
    for (const [row, [min, max]] of Object.entries(TAB1.B_19)) {
      const meio = (min + max) / 2;
      const tol = TAB3[row];
      const vars = { [`gr_proj_passando_${row}`]: meio, [`lim_gr_ft_tol_${row}`]: tol, faixa_granulometrica: "B_19" };
      const ftMin = tryEvaluate(formula(`FE20_gr_ft_min_${row}`), vars);
      const ftMax = tryEvaluate(formula(`FE20_gr_ft_max_${row}`), vars);
      expect([row, ftMin]).toEqual([row, Math.max(meio - tol, min)]);
      expect([row, ftMax]).toEqual([row, Math.min(meio + tol, max)]);
    }
  });
});

describe("FE20 — Variantes wiring (getSpec com variante)", () => {
  it("getSpec('FE20') sem variante retorna base spec (4 variantes preservadas)", () => {
    const spec = getSpec("FE20");
    expect(spec).not.toBeNull();
    expect(spec?.fe_code).toBe("FE20");
    expect(spec?.variantes?.length).toBe(4);
    // T-187: atributo faixa_granulometrica base lista as 4 faixas (default B_19)
    const faixaBase = spec?.atributos.find((c) => c.name === "faixa_granulometrica");
    expect(faixaBase).toBeDefined();
  });

  it("getSpec('FE20', undefined) == getSpec('FE20') (silent fallback)", () => {
    const withUndefined = getSpec("FE20", undefined);
    const without = getSpec("FE20");
    expect(withUndefined?.atributos.length).toBe(without?.atributos.length);
    expect(withUndefined?.formulas.length).toBe(without?.formulas.length);
  });

  it("getSpec('FE20', '') == base (variante vazia → fallback)", () => {
    const spec = getSpec("FE20", "");
    expect(spec?.atributos.filter((a) => !a.oculto).length).toBe(9);
  });

  it("getSpec('FE20', 'codigo_inexistente') retorna base spec (silent fallback)", () => {
    const spec = getSpec("FE20", "codigo_inexistente");
    expect(spec).not.toBeNull();
    // Deve retornar base — contagem de atributos sem merge
    const faixa = spec?.atributos.find((c) => c.name === "faixa_granulometrica");
    // Não aplicou override → options da base (as 4 faixas)
    expect(faixa?.options?.length).toBe(4);
  });

  it("getSpec('FE20', 'b_19') retorna spec com faixa_granulometrica options = [B_19]", () => {
    const spec = getSpec("FE20", "b_19");
    expect(spec).not.toBeNull();
    const faixa = spec?.atributos.find((c) => c.name === "faixa_granulometrica");
    expect(faixa?.options).toBeDefined();
    expect(faixa?.options?.length).toBe(1);
    expect(faixa?.options?.[0].value).toBe("B_19");
    expect(faixa?.options?.[0].label).toContain("B-19");
  });

  it("variante merge: apenas atributo faixa_granulometrica substituído (outros preservados)", () => {
    const spec = getSpec("FE20", "b_19");
    // Demais atributos preservados
    const names = spec?.atributos.map((c) => c.name);
    expect(names).toContain("usina");
    expect(names).toContain("ligante");
    expect(names).toContain("metodo_teor");
    expect(names).toContain("teor_projeto");
    // Total atributos permanece 9 (faixa substituída, não appended)
    expect(spec?.atributos.filter((a) => !a.oculto).length).toBe(9);
  });

  it("variante merge: formulas preservadas (sem override de formulas)", () => {
    const spec = getSpec("FE20", "b_19");
    expect(spec?.formulas.length).toBe(141);
    // Outputs das formulas inalterados
    const outputs = spec?.formulas.map((f) => f.output);
    expect(outputs).toContain("tl_teor_bruto");
    expect(outputs).toContain("ms_estabilidade_media");
    expect(outputs).toContain("vol_vv");
    expect(outputs).toContain("isc_status_contrato_global");
  });

  it("variante merge: resultado_bruto preservado (sem override)", () => {
    const spec = getSpec("FE20", "d_9_5");
    // T-187: gmb_projeto substitui rice_densidade_projeto_kgm3 (14), entra
    // gb_ligante (15) e gr_projeto (16)
    expect(spec?.resultado_bruto.length).toBe(16);
  });
});

describe("FE20 — Variantes: 4 faixas DNIT 031/2024-ES Tab. 1 (it.each)", () => {
  const variantes = [
    { code: "a_25", value: "A_25", labelContains: "A-25" },
    { code: "b_19", value: "B_19", labelContains: "B-19" },
    { code: "c_12_5", value: "C_12_5", labelContains: "C-12,5" },
    { code: "d_9_5", value: "D_9_5", labelContains: "D-9,5" },
  ];

  for (const { code, value, labelContains } of variantes) {
    it(`variante '${code}' → faixa_granulometrica options[0].value = '${value}'`, () => {
      const spec = getSpec("FE20", code);
      const faixa = spec?.atributos.find((c) => c.name === "faixa_granulometrica");
      expect(faixa?.options).toBeDefined();
      expect(faixa?.options?.length).toBe(1);
      expect(faixa?.options?.[0].value).toBe(value);
      expect(faixa?.options?.[0].label).toContain(labelContains);
    });
  }
});

describe("FE20 — Variantes: reatividade (calcular com spec resolvido)", () => {
  it("calcular com spec resolvido por variante produz mesmos outputs de fórmulas", () => {
    const specBase = getSpec("FE20");
    const specVariante = getSpec("FE20", "b_19");
    // Ambos devem produzir mesmos resultados numéricos (override não afeta cálculo)
    const rBase = calcular(specBase!, nominal);
    const rVariante = calcular(specVariante!, nominal);
    expect(rBase.tl_teor_bruto).toBeCloseTo(rVariante.tl_teor_bruto as number, 5);
    expect(rBase.ms_estabilidade_media).toBeCloseTo(
      rVariante.ms_estabilidade_media as number,
      5
    );
    expect(rBase.vol_vv).toBeCloseTo(rVariante.vol_vv as number, 5);
  });
});

// ----------------------------------------------------------------------------
// Integração chain (TL → MS → VOL → ISC)
// ----------------------------------------------------------------------------

describe("FE20 — Integração chain end-to-end", () => {
  it("cadeia completa: TL → MS → VOL → ISC produz isc_status_contrato_global = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    // TL chain
    expect(r.tl_teor_corrigido).toBeCloseTo(5.0, 5);
    expect(r.tl_status_contrato).toBe(1);
    // MS chain
    expect(r.ms_densidade_bulk_media).toBeCloseTo(2.25, 5);
    expect(r.ms_status_estabilidade).toBe(1);
    // VOL chain (depende de ms_densidade_bulk_media + rice_gmm; GC usa gmb_projeto)
    expect(r.vol_vv).toBeCloseTo(5.0633, 3);
    expect(r.vol_status_vv).toBe(1);
    expect(r.vol_status_gc).toBe(1);
    // ISC chain (depende de TL + MS + VOL)
    expect(r.isc_status_contrato_global).toBe(1);
    expect(r.isc_classificacao_final).toBe(1);
  });

  it("quebra de cadeia TL: tl_m14=null propaga null por toda chain", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      tl_m14: null,
    });
    expect(r.tl_teor_bruto).toBeNull();
    expect(r.tl_teor_corrigido).toBeNull();
    // abs(null) → null; null <= 0.5 → null; ternário propaga null (não 0)
    expect(r.tl_status_contrato).toBeNull();
    // MSC e VOL continuam funcionando (cadeias independentes)
    expect(r.ms_densidade_bulk_media).toBeCloseTo(2.25, 5);
    expect(r.vol_vv).toBeCloseTo(5.0633, 3);
  });

  it("quebra de cadeia MS: ms_cp*_massa_ar=null propaga para VOL", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { massa_ar: null },
      cp2: { massa_ar: null },
      cp3: { massa_ar: null },
    }));
    expect(r.ms_cp1_densidade_bulk).toBeNull();
    expect(r.ms_densidade_bulk_media).toBeNull();
    // VOL chain dependente de ms_densidade_bulk_media
    expect(r.vol_vv).toBeNull();
    // ternário com null → null propagation (não 0)
    expect(r.vol_status_vv).toBeNull();
  });

  it("Rice gmm null bloqueia Vv mas TL/MS permanecem (GC não depende do Gmm desde T-187)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      rice_gmm: null,
    });
    expect(r.tl_teor_bruto).toBeCloseTo(5.0, 5);
    expect(r.ms_estabilidade_media).toBeCloseTo(12, 5);
    expect(r.ms_densidade_bulk_media).toBeCloseTo(2.25, 5);
    // VOL chain bloqueada
    expect(r.vol_vv).toBeNull();
    expect(r.vol_grau_compactacao).toBeCloseTo(94.9367, 3);
    expect(r.rice_densidade_maxima_kgm3).toBeNull();
  });

  it("lote reprovado: estabilidade baixa derruba isc_status_contrato_global", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { estabilidade: 4.5 },
      cp2: { estabilidade: 4.5 },
      cp3: { estabilidade: 4.5 },
    }));
    expect(r.ms_estabilidade_media).toBeCloseTo(4.5, 5);
    expect(r.ms_status_estabilidade).toBe(0); // min 4.5 < 4.9 kN (500 Kgf)
    expect(r.isc_estabilidade_classificacao).toBe(3); // fraco
    expect(r.isc_status_contrato_global).toBe(0); // estabilidade(0) → global 0
    expect(r.isc_classificacao_final).toBeGreaterThan(1); // não A
  });
});

// ----------------------------------------------------------------------------
// getSpec / FICHA_CATALOG lookup
// ----------------------------------------------------------------------------

describe("FE20 — FICHA_CATALOG lookup", () => {
  it("'FE20' está catalogado em FICHA_CATALOG", () => {
    expect(FICHA_CATALOG.FE20).toBeDefined();
    expect(FICHA_CATALOG.FE20.fe_code).toBe("FE20");
  });

  it("isCatalogedDeep('FE20') = true", () => {
    expect(isCatalogedDeep("FE20")).toBe(true);
  });

  it("listFeCodes() inclui 'FE20'", () => {
    const codes = listFeCodes();
    expect(codes).toContain("FE20");
  });

  it("getSpec('fe20') case-insensitive (lowercase) retorna spec", () => {
    const spec = getSpec("fe20");
    expect(spec).not.toBeNull();
    expect(spec?.fe_code).toBe("FE20");
  });

  it("FICHA_CATALOG tem pelo menos 7 entries após FE20 (Wave 1 7/7)", () => {
    const keys = Object.keys(FICHA_CATALOG);
    expect(keys.length).toBeGreaterThanOrEqual(7);
    expect(keys).toContain("FE02");
    expect(keys).toContain("FE17");
    expect(keys).toContain("FE19");
    expect(keys).toContain("FE20");
    expect(keys).toContain("FE22");
    expect(keys).toContain("FE33");
    expect(keys).toContain("FE34");
  });
});

// ----------------------------------------------------------------------------
// T-40.B Phase 2 — abas nativas (5 abas espelham o fluxo laboratorial)
// ----------------------------------------------------------------------------

describe("FE20 — abas nativas (T-40.B Phase 2)", () => {
  const spec = FE20_TEOR_GRANUL_MARSHALL;

  it("define exatamente 5 abas", () => {
    expect(spec.abas).toBeDefined();
    expect(spec.abas).toHaveLength(5);
  });

  it("abas têm ids e labels esperados (fluxo laboratorial)", () => {
    const abas = spec.abas!;
    expect(abas.map((a) => a.id)).toEqual([
      "teor_ligante",
      "granulometria",
      "marshall",
      "rice_volumetria",
      "isc_classificacao",
    ]);
    expect(abas.every((a) => a.label.length > 0)).toBe(true);
  });

  it("cada campo de aba existe em atributos, resultado_bruto ou outputs de fórmulas", () => {
    const validos = new Set<string>([
      ...spec.atributos.map((c) => c.name),
      ...spec.resultado_bruto.map((c) => c.name),
      ...spec.formulas.map((f) => f.output),
    ]);
    for (const aba of spec.abas!) {
      for (const campo of aba.campos) {
        expect(validos.has(campo), `aba '${aba.id}' campo '${campo}' inválido`).toBe(true);
      }
    }
  });

  it("todos os 9 atributos de identificação estão na Aba 1 (Teor de Ligante)", () => {
    const aba1 = spec.abas![0];
    for (const attr of spec.atributos.filter((a) => !a.oculto)) {
      expect(aba1.campos, `atributo '${attr.name}' ausente da Aba 1`).toContain(attr.name);
    }
  });

  it("abas 2-5 não duplicam atributos de identificação (só Aba 1)", () => {
    const attrNames = new Set(spec.atributos.map((c) => c.name));
    for (let i = 1; i < spec.abas!.length; i++) {
      const aba = spec.abas![i];
      const duplicados = aba.campos.filter((c) => attrNames.has(c));
      expect(duplicados, `aba '${aba.id}' duplica atributos: ${duplicados}`).toEqual([]);
    }
  });

  it("variantes ainda resolvem com abas definidas (deep-merge não conflita)", () => {
    const resolved = getSpec("FE20", "a_25");
    expect(resolved).not.toBeNull();
    expect(resolved!.abas).toBeDefined();
    expect(resolved!.abas).toHaveLength(5);
    // A variante sobrescreve só faixa_granulometrica, não toca abas.
    const faixaCampo = resolved!.atributos.find((c) => c.name === "faixa_granulometrica");
    expect(faixaCampo).toBeDefined();
  });
});

// ----------------------------------------------------------------------------
// T-182 — vereditos normativos (DNIT 031/2024-ES, 427/2020-ME, 428/2022-ME)
// ----------------------------------------------------------------------------

describe("FE20 — vereditos T-182 (fórmulas corrigidas)", () => {
  const avaliar = (id: string, vars: Record<string, unknown>) => {
    const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.id === id);
    if (!f) throw new Error(`fórmula ${id} ausente`);
    return tryEvaluate(f.formula_expr, vars);
  };

  it("gr_status_faixa (T-182: só nº 4 e nº 200 contra a B-19) virou a faixa de trabalho nas 12 peneiras (T-187)", () => {
    const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.id === "FE20_gr_status_faixa");
    expect(f?.nota).toContain(
      "Corrigido em 2026-10 (T-187) — antes: só nº 4 e nº 200 contra a faixa B-19"
    );
    for (const row of SERIE_031) {
      expect(f?.formula_expr).toContain(`gr_passando_${row} >= gr_ft_min_${row}`);
      expect(f?.formula_expr).toContain(`gr_passando_${row} <= gr_ft_max_${row}`);
    }
  });

  it("ms_status_estabilidade segue DNIT 031/2024-ES Tab. 4: ≥ 500 kgf = 4,903 kN", () => {
    const st = (e: number) => avaliar("FE20_ms_status_estabilidade", { ms_estabilidade_min: e, lim_ms_estab_min_kn: 4.903 });
    expect(st(4.902)).toBe(0); // antes 1
    expect(st(4.903)).toBe(1);
    expect(st(4.9)).toBe(0); // antes 1 (499,7 kgf)
  });

  it("isc_estabilidade_classificacao usa o piso 4,903 kN (500 kgf, DNIT 031/2024-ES Tab. 4)", () => {
    const cl = (e: number) =>
      avaliar("FE20_isc_estabilidade_classificacao", { ms_estabilidade_media: e });
    expect(cl(4.9)).toBe(3); // antes 2
    expect(cl(4.95)).toBe(2);
    expect(cl(8.1)).toBe(1);
  });

  it("rice_densidade_maxima_kgm3 segue DNIT 427/2020-ME Eq. 2: 2,450 × 0,9971 × 1000 = 2442,895", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, { rice_gmm: 2.45 });
    expect(r.rice_densidade_maxima_kgm3).toBeCloseTo(2442.895, 3);
  });

  it("vol_grau_compactacao = Gmb do CP / Gmb de projeto: 2,350 / 2,400 × 100 = 97,917", () => {
    const vars = { ms_densidade_bulk_media: 2.35, gmb_projeto: 2.4 };
    expect(avaliar("FE20_vol_grau_compactacao", vars)).toBeCloseTo(97.917, 3);
  });

  describe("vol_status_vam segue DNIT 031/2024-ES Tab. 5 (interpolação linear em Vv)", () => {
    const lim = {
      lim_vol_vam_tnm_9_5_vv3: 14,
      lim_vol_vam_tnm_9_5_vv4: 15,
      lim_vol_vam_tnm_9_5_vv5: 16,
      lim_vol_vam_tnm_12_5_vv3: 13,
      lim_vol_vam_tnm_12_5_vv4: 14,
      lim_vol_vam_tnm_12_5_vv5: 15,
      lim_vol_vam_tnm_19_vv3: 12,
      lim_vol_vam_tnm_19_vv4: 13,
      lim_vol_vam_tnm_19_vv5: 14,
      lim_vol_vam_tnm_25_vv3: 11,
      lim_vol_vam_tnm_25_vv4: 12,
      lim_vol_vam_tnm_25_vv5: 13,
    };
    const st = (tmn: string, vv: number, vam: number) =>
      avaliar("FE20_vol_status_vam", { ...lim, tmn_mm: tmn, vol_vv: vv, vol_vam: vam });

    it("TNM 9,5, Vv 4,5 → mínimo 15,5: VAM 15,3 reprova (antes, degrau vv4 = 15, aprovava)", () => {
      expect(st("9.5", 4.5, 15.3)).toBe(0);
      expect(st("9.5", 4.5, 15.5)).toBe(1);
    });

    it("TNM 9,5, Vv 3,0 → mínimo 14: VAM 14,5 aprova", () => {
      expect(st("9.5", 3, 14.5)).toBe(1);
    });

    it("piso e teto: Vv 2,5 usa o mínimo de Vv 3 (14); Vv 5,5 usa o de Vv 5 (16)", () => {
      expect(st("9.5", 2.5, 14)).toBe(1);
      expect(st("9.5", 2.5, 13.9)).toBe(0);
      expect(st("9.5", 5.5, 15.9)).toBe(0);
      expect(st("9.5", 5.5, 16)).toBe(1);
    });

    it("TNM 19, Vv 3,5 → mínimo 12,5", () => {
      expect(st("19", 3.5, 12.4)).toBe(0);
      expect(st("19", 3.5, 12.5)).toBe(1);
    });
  });

  it("tl_status_filer_betume é calculado com entradas completas (fíler/betume avaliado depois de gr_passando_200 e vol_pbe)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    // T-187: F/A = P200 / Pbe (DNIT 449/2024-PRO Eq. 6). Nominal: Gmm 2,370,
    // teor 5, Gb 1,02, Gsb 2,650 → Gse 2,547, Pba −1,55, Pbe 6,47;
    // P200 = 5 → F/A 0,773 → dentro de 0,6–1,6.
    expect(r.tl_filer_betume_ratio).toBeCloseTo(5 / (r.vol_pbe as number), 6);
    expect(r.tl_filer_betume_ratio).toBeCloseTo(0.773, 3);
    expect(r.tl_status_filer_betume).toBe(1);
  });

  it("isc_status_contrato_global exige também VAM, RBV e F/A (DNIT 031/2024-ES §7.2.2, Tab. 4–5; política do cliente, asfalto 12)", () => {
    const todos = {
      tl_status_contrato: 1,
      ms_status_estabilidade: 1,
      vol_status_vv: 1,
      vol_status_vam: 1,
      vol_status_pbf: 1,
      tl_status_filer_betume: 1,
      vol_status_gc: 1,
      // A4: os 4 status acrescentados ao global (ver o teste dedicado abaixo).
      gr_status_faixa: 1,
      rt_status: 1,
      ms_absorcao_status: 1,
      ms_status_gmb_grupo: 1,
    };
    const st = (v: Record<string, number>) => avaliar("FE20_isc_status_contrato_global", v);
    expect(st(todos)).toBe(1);
    expect(st({ ...todos, vol_status_vam: 0 })).toBe(0); // antes 1
    expect(st({ ...todos, tl_status_filer_betume: 0 })).toBe(0); // antes 1
    expect(st({ ...todos, vol_status_pbf: 0 })).toBe(0); // antes 1
  });

  // A4 (auditoria fichas fase 0, 2026-11-23): o global omitia granulometria,
  // RT, absorção e Gmb do grupo — lote com a mistura fora da faixa de trabalho
  // saía aprovado. Débito registrado no SPECS §Qualidade-Formulas-R3 §10.
  it("isc_status_contrato_global: faixa de trabalho, RT, absorção ou Gmb do grupo reprovado derruba o lote (A4)", () => {
    const todos = {
      tl_status_contrato: 1,
      ms_status_estabilidade: 1,
      vol_status_vv: 1,
      vol_status_vam: 1,
      vol_status_pbf: 1,
      tl_status_filer_betume: 1,
      vol_status_gc: 1,
      gr_status_faixa: 1,
      rt_status: 1,
      ms_absorcao_status: 1,
      ms_status_gmb_grupo: 1,
    };
    const st = (v: Record<string, number>) => avaliar("FE20_isc_status_contrato_global", v);
    expect(st(todos)).toBe(1);
    expect(st({ ...todos, gr_status_faixa: 0 })).toBe(0);
    expect(st({ ...todos, rt_status: 0 })).toBe(0);
    expect(st({ ...todos, ms_absorcao_status: 0 })).toBe(0);
    expect(st({ ...todos, ms_status_gmb_grupo: 0 })).toBe(0);
  });

  it("isc_status_contrato_global cita a DNIT 031/2024-ES", () => {
    const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.id === "FE20_isc_status_contrato_global");
    expect(f?.norma).toBe("DNIT 031/2024-ES §7.2.2 e Tab. 4–5 / política do cliente, asfalto 06 e asfalto 12");
  });

  it("tl_m20 é correção em p.p. de teor (DNIT 158/2011-ME §4): faixa ±5 com 2 casas", () => {
    const campo = FE20_TEOR_GRANUL_MARSHALL.resultado_bruto.find((c) => c.name === "tl_m20");
    expect(campo?.min).toBe(-5);
    expect(campo?.max).toBe(5);
    expect(campo?.decimals).toBe(2);
    const schema = buildFieldSchema(campo!);
    expect(schema.safeParse(0.25).success).toBe(true);
    // ±5 p.p. virou aviso (faixa usual); só correção absurda (>500 p.p.) é impossível.
    expect(schema.safeParse(10).success).toBe(true);
    expect(avaliarNumero(10, limitesDe(campo!)).estado).toBe("aviso");
    expect(schema.safeParse(1000).success).toBe(false);
    expect(
      tryEvaluate(
        FE20_TEOR_GRANUL_MARSHALL.formulas.find((f) => f.id === "FE20_tl_teor_corrigido")!
          .formula_expr,
        { tl_teor_bruto: 5.3, tl_m20: 0.25 }
      )
    ).toBeCloseTo(5.05, 6);
  });
});

// ----------------------------------------------------------------------------
// T-187 — volumetria DNIT 449/2024-PRO, absorção, Gmb do grupo, estabilidade
// corrigida, alerta Vv ≥ 10 % (SPECS §Qualidade-Formulas-R3 §5)
// ----------------------------------------------------------------------------

describe("FE20 — T-187: Gse/Pba/Pbe e F/A pela DNIT 449/2024-PRO Eq. 3–6", () => {
  // Teor 5,0 % (MUFLA 2000→1900), Gmm 2,480, Gb 1,02, Gsb 2,650, P200 = 6 %.
  const base = withGR({ ...nominal, rice_gmm: 2.48 }, { "200": 94 });
  const gse = 95 / (100 / 2.48 - 5 / 1.02);
  const pba = (100 * (gse - 2.65)) / (2.65 * gse) * 1.02;
  const pbe = 5 - (pba / 100) * 95;

  it("vol_gse = (100 − Pb)/(100/Gmm − Pb/Gb) ≈ 2,682 (Eq. 3)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, base);
    expect(r.vol_gse).toBeCloseTo(gse, 6);
    expect(r.vol_gse).toBeCloseTo(2.682, 3);
  });

  it("vol_pba = 100·(Gse − Gsb)/(Gsb·Gse)·Gb ≈ 0,46 % (Eq. 4)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, base);
    expect(r.vol_pba).toBeCloseTo(pba, 6);
    expect(r.vol_pba).toBeCloseTo(0.46, 2);
  });

  it("vol_pbe = Pb − Pba/100·(100 − Pb) ≈ 4,56 % (Eq. 5)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, base);
    expect(r.vol_pbe).toBeCloseTo(pbe, 6);
    expect(r.vol_pbe).toBeCloseTo(4.56, 2);
  });

  it("tl_filer_betume_ratio = P200/Pbe ≈ 1,315 (Eq. 6) — não mais P200/Pb (= 1,20)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, base);
    expect(r.gr_passando_200).toBeCloseTo(6, 6);
    expect(r.tl_filer_betume_ratio).toBeCloseTo(6 / pbe, 6);
    expect(r.tl_filer_betume_ratio).toBeCloseTo(1.315, 2);
    expect(r.tl_status_filer_betume).toBe(1);
  });

  it("sem gb_ligante: Gse, Pba, Pbe, F/A e o status saem null (nunca aprovados)", () => {
    const { gb_ligante: _omit, ...semGb } = base;
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, semGb);
    expect(r.vol_gse).toBeNull();
    expect(r.vol_pba).toBeNull();
    expect(r.vol_pbe).toBeNull();
    expect(r.tl_filer_betume_ratio).toBeNull();
    expect(r.tl_status_filer_betume).toBeNull();
  });

  it("fórmulas citam a DNIT 449/2024-PRO e a F/A registra a expressão antiga na nota", () => {
    const f = (o: string) => FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.output === o);
    expect(f("vol_gse")?.norma).toBe("DNIT 449/2024-PRO §4.3 Eq. 3");
    expect(f("vol_pba")?.norma).toBe("DNIT 449/2024-PRO §4.4 Eq. 4");
    expect(f("vol_pbe")?.norma).toBe("DNIT 449/2024-PRO §4.5 Eq. 5");
    expect(f("tl_filer_betume_ratio")?.formula_expr).toBe("gr_passando_200 / vol_pbe");
    expect(f("tl_filer_betume_ratio")?.norma).toBe("DNIT 449/2024-PRO §4.6 Eq. 6");
    expect(f("tl_filer_betume_ratio")?.nota).toContain(
      "Corrigido em 2026-10 (T-187) — antes: gr_passando_200 / tl_teor_corrigido"
    );
  });

  it("aba Rice + Volumetria mostra Gsb, Gb e os três outputs novos", () => {
    const aba = FE20_TEOR_GRANUL_MARSHALL.abas!.find((a) => a.id === "rice_volumetria")!;
    for (const c of ["gs_agregado", "gb_ligante", "vol_gse", "vol_pba", "vol_pbe"]) {
      expect(aba.campos).toContain(c);
    }
  });

  it("todo input obrigatório de resultado_bruto aparece em alguma aba (senão a grade o esconde)", () => {
    const naAba = new Set(FE20_TEOR_GRANUL_MARSHALL.abas!.flatMap((a) => a.campos));
    const fora = FE20_TEOR_GRANUL_MARSHALL.resultado_bruto
      .filter((c) => c.required && !naAba.has(c.name))
      .map((c) => c.name);
    expect(fora).toEqual([]);
  });
});

describe("FE20 — T-187: absorção dos CPs (DNIT 428/2022-ME §6.1.4 Eq. 1)", () => {
  it("absorção por CP = 100·(C − A)/(C − B); nominal (C = A) → 0 % e status 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    for (const n of [1, 2, 3]) expect(r[`ms_cp${n}_absorcao_pct`]).toBeCloseTo(0, 6);
    expect(r.ms_absorcao_status).toBe(1);
  });

  it("CP1 1,96 % e CP2 2,91 % → status 0 (acima de 2 %, refazer pelo §6.2)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { massa_ssd: 1135 }, // 100·10/510
      cp2: { massa_ssd: 1140 }, // 100·15/515
    }));
    expect(r.ms_cp1_absorcao_pct).toBeCloseTo(1000 / 510, 6);
    expect(r.ms_cp2_absorcao_pct).toBeCloseTo(1500 / 515, 6);
    expect(r.ms_absorcao_status).toBe(0);
  });

  it("todos ≤ 2 % → status 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { massa_ssd: 1135 },
      cp3: { massa_ssd: 1130 },
    }));
    expect(r.ms_absorcao_status).toBe(1);
  });

  it("sem massas: absorção e status null", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...nominal, ms_cp_tabela: { values: {} } });
    expect(r.ms_cp1_absorcao_pct).toBeNull();
    expect(r.ms_absorcao_status).toBeNull();
  });
});

describe("FE20 — T-187: Gmb do grupo ± 0,020 da média (DNIT 447/2024-ME §5 f)", () => {
  it("CPs idênticos → 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.ms_status_gmb_grupo).toBe(1);
  });

  it("Gmb 2,270 / 2,250 / 2,250 (desvios 0,013 e 0,007) → 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { massa_ar: 1135, massa_submersa: 635, massa_ssd: 1135 },
    }));
    expect(r.ms_cp1_densidade_bulk).toBeCloseTo(2.27, 6);
    expect(r.ms_status_gmb_grupo).toBe(1);
  });

  it("Gmb 2,300 / 2,250 / 2,250 (máx − média = 0,033) → 0", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { massa_ar: 1150, massa_submersa: 650, massa_ssd: 1150 },
    }));
    expect(r.ms_status_gmb_grupo).toBe(0);
  });

  it("Gmb 2,200 / 2,250 / 2,250 (média − mín = 0,033) → 0", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { massa_ar: 1100, massa_submersa: 600, massa_ssd: 1100 },
    }));
    expect(r.ms_status_gmb_grupo).toBe(0);
  });

  it("CP sem massas → média null → status null", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp3: { massa_ar: null, massa_submersa: null, massa_ssd: null },
    }));
    expect(r.ms_status_gmb_grupo).toBeNull();
  });
});

describe("FE20 — T-187: estabilidade corrigida E' = f·E e espessura (DNIT 447/2024-ME §7 Eq. 1)", () => {
  const cps = withMS(nominal, {
    cp1: { estabilidade: 9, fator_f: 1.09, espessura_mm: 63 },
    cp2: { estabilidade: 9, espessura_mm: 68 },
    cp3: { estabilidade: 9 },
  });

  it("9,0 kN × f 1,09 → 9,81; f vazio → 9,0 (f = 1)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, cps);
    expect(r.ms_cp1_estabilidade_corrigida).toBeCloseTo(9.81, 6);
    expect(r.ms_cp2_estabilidade_corrigida).toBeCloseTo(9, 6);
    expect(r.ms_cp3_estabilidade_corrigida).toBeCloseTo(9, 6);
  });

  it("média/mín/máx/amplitude leem a estabilidade corrigida", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, cps);
    expect(r.ms_estabilidade_media).toBeCloseTo((9.81 + 9 + 9) / 3, 6);
    expect(r.ms_estabilidade_min).toBeCloseTo(9, 6);
    expect(r.ms_estabilidade_max).toBeCloseTo(9.81, 6);
    expect(r.ms_estabilidade_range).toBeCloseTo(0.81, 6);
  });

  it("status de estabilidade usa E': E 4,6 × f 1,09 = 5,01 ≥ 4,903 → 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, {
      cp1: { estabilidade: 4.6, fator_f: 1.09 },
      cp2: { estabilidade: 4.6, fator_f: 1.09 },
      cp3: { estabilidade: 4.6, fator_f: 1.09 },
    }));
    expect(r.ms_status_estabilidade).toBe(1);
  });

  it("espessura 63 mm → 1; 68 mm → 0; vazia → null (63,5 ± 2,5 mm)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, cps);
    expect(r.ms_cp1_espessura_status).toBe(1);
    expect(r.ms_cp2_espessura_status).toBe(0);
    expect(r.ms_cp3_espessura_status).toBeNull();
  });

  it("fronteiras da espessura: 61 e 66 → 1; 60,9 e 66,1 → 0", () => {
    const st = (e: number) =>
      calcular(FE20_TEOR_GRANUL_MARSHALL, withMS(nominal, { cp1: { espessura_mm: e } }))
        .ms_cp1_espessura_status;
    expect(st(61)).toBe(1);
    expect(st(66)).toBe(1);
    expect(st(60.9)).toBe(0);
    expect(st(66.1)).toBe(0);
  });

  it("aba Marshall lista os outputs novos", () => {
    const aba = FE20_TEOR_GRANUL_MARSHALL.abas!.find((a) => a.id === "marshall")!;
    for (const c of [
      "ms_cp1_estabilidade_corrigida", "ms_cp2_estabilidade_corrigida", "ms_cp3_estabilidade_corrigida",
      "ms_cp1_espessura_status", "ms_cp2_espessura_status", "ms_cp3_espessura_status",
      "ms_cp1_absorcao_pct", "ms_cp2_absorcao_pct", "ms_cp3_absorcao_pct",
      "ms_absorcao_status", "ms_status_gmb_grupo",
    ]) {
      expect(aba.campos).toContain(c);
    }
  });
});

describe("FE20 — T-187: alerta Vv ≥ 10 % no rice_gmm (DNIT 428/2022-ME §6.3)", () => {
  const MSG =
    "Vv ≥ 10 %: a Eq. 6 da DNIT 428/2022-ME não se aplica; usar volume geométrico (§6.3)";
  const alertas = (v: Record<string, unknown>) =>
    validar(FE20_TEOR_GRANUL_MARSHALL, v).filter((i) => i.campo === "rice_gmm");

  it("nominal (Vv 5,06 %) → sem alerta", () => {
    expect(alertas(nominal)).toEqual([]);
  });

  it("Gmm 2,600 com Gmb 2,250 (Vv 13,5 %) → alerta", () => {
    expect(alertas({ ...nominal, rice_gmm: 2.6 })).toEqual([
      { campo: "rice_gmm", severidade: "alerta", mensagem: MSG },
    ]);
  });

  it("fronteira: Vv 10,0 % → alerta; 9,9 % → sem alerta", () => {
    expect(alertas({ ...nominal, rice_gmm: 2.25 / 0.899 })).toHaveLength(1);
    expect(alertas({ ...nominal, rice_gmm: 2.25 / 0.901 })).toEqual([]);
  });

  it("sem as massas dos CPs → sem alerta (Vv não calculável)", () => {
    expect(alertas({ ...nominal, rice_gmm: 2.6, ms_cp_tabela: { values: {} } })).toEqual([]);
  });
});

// ----------------------------------------------------------------------------
// T-187 — curva de projeto e faixa de trabalho (DNIT 031/2024-ES §5.2, Tab. 1,
// Tab. 3, Anexo B, §7.2.3; política do cliente, asfalto 06) — SPECS §Qualidade-Formulas-R3 §6
// ----------------------------------------------------------------------------

describe("FE20 — T-187: curva de projeto e faixa de trabalho (DNIT 031/2024-ES Tab. 1 e Tab. 3)", () => {
  const PASSANTE_PROJETO_B19 = [100, 95, 80, 68, 56, 49, 36, 26, 19, 13, 8, 5];

  it("gr_proj_passando_{row} = 100 − % retida acumulada de projeto nas 12 peneiras", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    SERIE_031.forEach((row, i) => {
      expect(r[`gr_proj_passando_${row}`]).toBeCloseTo(PASSANTE_PROJETO_B19[i], 6);
    });
  });

  it("B-19: gr_ft_min_1_2 = max(80 − 7, 70) = 73 e gr_ft_max_3_4 = min(95 + 7, 100) = 100", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.gr_ft_min_1_2).toBeCloseTo(73, 6);
    expect(r.gr_ft_max_3_4).toBeCloseTo(100, 6);
  });

  it("B-19: faixa de trabalho = projeto ± Tab. 3, sem extrapolar a faixa, nas 12 peneiras", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    const esperado: Record<string, [number, number]> = {
      "1": [100, 100], // faixa 100 (TNM 19 mm)
      "3_4": [90, 100], // 95 ± 7 → piso da faixa 90
      "1_2": [73, 87],
      "3_8": [61, 75],
      "1_4": [49, 63],
      "4": [44, 54], // ± 5
      "8": [31, 41],
      "16": [21, 31],
      "30": [14, 24],
      "50": [9, 17], // ± 4
      "100": [5, 11], // ± 3
      "200": [3, 7], // ± 2
    };
    for (const row of SERIE_031) {
      expect(r[`gr_ft_min_${row}`], `min ${row}`).toBeCloseTo(esperado[row][0], 6);
      expect(r[`gr_ft_max_${row}`], `max ${row}`).toBeCloseTo(esperado[row][1], 6);
    }
  });

  it("mistura dentro da faixa de trabalho em todas as peneiras → gr_status_faixa = 1", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, nominal);
    expect(r.gr_status_faixa).toBe(1);
  });

  it("nº 200 com 8 % passante (projeto 5 + 2 = 7) → gr_status_faixa = 0", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withGR(nominal, { "200": 92 }));
    expect(r.gr_passando_200).toBeCloseTo(8, 6);
    expect(r.gr_status_faixa).toBe(0);
  });

  it("uma peneira intermediária fora (nº 30 = 25 % > 19 + 5) interrompe → 0 (§7.2.3)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, withGR(nominal, { "30": 75 }));
    expect(r.gr_status_faixa).toBe(0);
  });

  it("C-12,5: 1\" e 3/4\" fixos em 100; 1/2\" = [max(95 − 7, 90), min(95 + 7, 100)] = [90, 100]", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, {
      ...nominal,
      faixa_granulometrica: "C_12_5",
      // passante 100/100/95/80/65/58/43/31/23/15/10/6
      gr_projeto: {
        retida_acumulada: {
          "1": 0, "3_4": 0, "1_2": 5, "3_8": 20, "1_4": 35, "4": 42,
          "8": 57, "16": 69, "30": 77, "50": 85, "100": 90, "200": 94,
        },
      },
    });
    expect(r.gr_ft_min_1).toBe(100);
    expect(r.gr_ft_max_1).toBe(100);
    expect(r.gr_ft_min_3_4).toBe(100);
    expect(r.gr_ft_max_3_4).toBe(100);
    expect(r.gr_ft_min_1_2).toBeCloseTo(90, 6);
    expect(r.gr_ft_max_1_2).toBeCloseTo(100, 6);
  });

  it("A-25 e D-9,5 limitam pela própria faixa da Tab. 1", () => {
    const a25 = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...nominal, faixa_granulometrica: "A_25" });
    expect(a25.gr_ft_min_1).toBeCloseTo(93, 6); // max(100 − 7, 90)
    expect(a25.gr_ft_max_200).toBeCloseTo(7, 6); // min(5 + 2, 7)
    const d95 = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...nominal, faixa_granulometrica: "D_9_5" });
    expect(d95.gr_ft_min_1_4).toBeCloseTo(65, 6); // max(56 − 7, 65)
    expect(d95.gr_ft_max_200).toBeCloseTo(7, 6); // min(5 + 2, 10)
  });

  it("sem curva de projeto → limites e status null (nunca finge aprovação)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...nominal, gr_projeto: undefined });
    expect(r.gr_proj_passando_4).toBeNull();
    expect(r.gr_ft_min_4).toBeNull();
    expect(r.gr_ft_max_4).toBeNull();
    expect(r.gr_status_faixa).toBeNull();
  });

  it("sem faixa ou com faixa fora das 4 da Tab. 1 → limites e status null", () => {
    for (const faixa of [undefined, "B_DNIT"]) {
      const r = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...nominal, faixa_granulometrica: faixa });
      expect(r.gr_ft_min_1_2, String(faixa)).toBeNull();
      expect(r.gr_status_faixa, String(faixa)).toBeNull();
    }
  });

  it("ordem: gr_proj_passando_* antes dos gr_ft_* e gr_status_faixa depois de todos", () => {
    const ids = FE20_TEOR_GRANUL_MARSHALL.formulas.map((f) => f.output);
    const status = ids.indexOf("gr_status_faixa");
    for (const row of SERIE_031) {
      const proj = ids.indexOf(`gr_proj_passando_${row}`);
      const min = ids.indexOf(`gr_ft_min_${row}`);
      const max = ids.indexOf(`gr_ft_max_${row}`);
      expect(proj).toBeGreaterThanOrEqual(0);
      expect(min).toBeGreaterThan(proj);
      expect(max).toBeGreaterThan(proj);
      expect(status).toBeGreaterThan(Math.max(min, max, ids.indexOf(`gr_passando_${row}`)));
    }
  });

  it("gr_ft_* citam DNIT 031/2024-ES §5.2, Tab. 3 e Anexo B", () => {
    const fts = FE20_TEOR_GRANUL_MARSHALL.formulas.filter((f) => f.output.startsWith("gr_ft_"));
    expect(fts).toHaveLength(24);
    for (const f of fts) {
      expect(f.id).toBe(`FE20_${f.output}`);
      expect(f.norma).toContain("DNIT 031/2024-ES §5.2, Tab. 3 e Anexo B");
    }
  });
});

describe("FE20 — T-187: rt_status configurável (lim_rt_min_mpa, política do cliente, asfalto 10)", () => {
  const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.id === "FE20_rt_status");
  const st = (vars: Record<string, unknown>) => tryEvaluate(f!.formula_expr, vars);

  it("rt_media 0,70 com lim_rt_min_mpa 0,65 → 1; com 0,75 → 0", () => {
    expect(st({ rt_media: 0.7, lim_rt_min_mpa: 0.65 })).toBe(1);
    expect(st({ rt_media: 0.7, lim_rt_min_mpa: 0.75 })).toBe(0);
  });

  it("sem lim_rt_min_mpa → null", () => {
    expect(st({ rt_media: 0.7 })).toBeNull();
  });

  it("norma cita DNIT 031/2024-ES Tab. 4 e o maior entre 0,65 MPa e o do projeto", () => {
    expect(f?.norma).toBe(
      "DNIT 031/2024-ES Tab. 4; política do cliente, asfalto 10 (o maior entre 0,65 MPa e o do projeto)"
    );
    expect(f?.nota).toContain("Corrigido em 2026-10 (T-187) — antes: rt_media >= 0.65 ? 1 : 0");
  });
});

// ----------------------------------------------------------------------------
// T-227 S3a.3 — gates da FE20 configuráveis (9 lim_* da 0122)
// ----------------------------------------------------------------------------

describe("FE20 — T-227 S3a.3: gates Marshall/fíler/Gmb configuráveis", () => {
  const ev = (id: string, vars: Record<string, unknown>) => {
    const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.id === id);
    if (!f) throw new Error(`fórmula ${id} ausente`);
    return tryEvaluate(f.formula_expr, vars);
  };
  const LIM = {
    lim_filer_betume_min: 0.6,
    lim_filer_betume_max: 1.6,
    lim_ms_absorcao_max_pct: 2,
    lim_ms_espessura_min_mm: 61,
    lim_ms_espessura_max_mm: 66,
    lim_ms_estab_min_kn: 4.903,
    lim_ms_fluxo_min_mm: 2,
    lim_ms_fluxo_max_mm: 4,
    lim_gmb_grupo_max: 0.02,
  };

  it("fíler/betume: o limite configurado muda o veredito", () => {
    const st = (r: number, l: Record<string, number> = {}) =>
      ev("FE20_tl_status_filer_betume", { tl_filer_betume_ratio: r, ...LIM, ...l });
    expect(st(0.7)).toBe(1);
    expect(st(0.7, { lim_filer_betume_min: 0.8 })).toBe(0);
    expect(st(1.5)).toBe(1);
    expect(st(1.5, { lim_filer_betume_max: 1.4 })).toBe(0);
    expect(ev("FE20_tl_status_filer_betume", { tl_filer_betume_ratio: 0.7 })).toBeNull();
  });

  it("absorção: lim_ms_absorcao_max_pct muda o veredito", () => {
    const cps = { ms_cp1_absorcao_pct: 1.5, ms_cp2_absorcao_pct: 1.5, ms_cp3_absorcao_pct: 1.5 };
    expect(ev("FE20_ms_absorcao_status", { ...cps, ...LIM })).toBe(1);
    expect(ev("FE20_ms_absorcao_status", { ...cps, ...LIM, lim_ms_absorcao_max_pct: 1 })).toBe(0);
  });

  it("espessura do CP: min e max configuráveis nos 3 CPs", () => {
    for (const n of [1, 2, 3]) {
      const id = `FE20_ms_cp${n}_espessura_status`;
      const v = { [`ms_cp${n}_espessura_mm`]: 63.5 };
      expect(ev(id, { ...v, ...LIM })).toBe(1);
      expect(ev(id, { ...v, ...LIM, lim_ms_espessura_min_mm: 64 })).toBe(0);
      expect(ev(id, { ...v, ...LIM, lim_ms_espessura_max_mm: 63 })).toBe(0);
    }
  });

  it("Gmb do grupo: lim_gmb_grupo_max muda o veredito", () => {
    const v = { ms_densidade_bulk_media: 2.4, ms_densidade_bulk_min: 2.39, ms_densidade_bulk_max: 2.41 };
    expect(ev("FE20_ms_status_gmb_grupo", { ...v, ...LIM })).toBe(1);
    expect(ev("FE20_ms_status_gmb_grupo", { ...v, ...LIM, lim_gmb_grupo_max: 0.005 })).toBe(0);
  });

  it("estabilidade mínima: lim_ms_estab_min_kn muda o veredito (8 kN = política do cliente)", () => {
    expect(ev("FE20_ms_status_estabilidade", { ms_estabilidade_min: 6, ...LIM })).toBe(1);
    expect(ev("FE20_ms_status_estabilidade", { ms_estabilidade_min: 6, ...LIM, lim_ms_estab_min_kn: 8 })).toBe(0);
  });

  it("fluência: min e max configuráveis", () => {
    expect(ev("FE20_ms_status_fluxo", { ms_fluxo_media: 3, ...LIM })).toBe(1);
    expect(ev("FE20_ms_status_fluxo", { ms_fluxo_media: 3, ...LIM, lim_ms_fluxo_min_mm: 3.5 })).toBe(0);
    expect(ev("FE20_ms_status_fluxo", { ms_fluxo_media: 3, ...LIM, lim_ms_fluxo_max_mm: 2.5 })).toBe(0);
  });

  it("defaults de norma reproduzem os literais antigos (fronteiras)", () => {
    expect(ev("FE20_ms_status_estabilidade", { ms_estabilidade_min: 4.903, ...LIM })).toBe(1);
    expect(ev("FE20_ms_status_estabilidade", { ms_estabilidade_min: 4.902, ...LIM })).toBe(0);
    expect(ev("FE20_ms_status_gmb_grupo", { ms_densidade_bulk_media: 2.4, ms_densidade_bulk_min: 2.38, ms_densidade_bulk_max: 2.4, ...LIM })).toBe(0);
  });

  it("indicadores internos seguem literais (não leem lim_*)", () => {
    for (const id of ["FE20_isc_estabilidade_classificacao", "FE20_isc_fluxo_classificacao"]) {
      const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.id === id)!;
      expect(f.formula_expr).not.toContain("lim_");
    }
  });
});

describe("FE20 — tolerância da faixa de trabalho configurável (T-227 S3a.7, DECISÃO-55)", () => {
  const TOL_DEFAULT: Record<string, number> = {
    "1": 7, "3_4": 7, "1_2": 7, "3_8": 7, "1_4": 7, "4": 5, "8": 5, "16": 5, "30": 5, "50": 4, "100": 3, "200": 2,
  };
  const limsDefault = Object.fromEntries(Object.entries(TOL_DEFAULT).map(([k, v]) => [`lim_gr_ft_tol_${k}`, v]));
  const saidas = (r: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(r).filter(([k]) => k.startsWith("gr_ft_") || k === "gr_status_faixa"));

  it("com os lim_gr_ft_tol_* no default de norma, gr_ft_* e gr_status_faixa são os de hoje (Tab. 3 literal)", () => {
    const r = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...nominal, ...limsDefault });
    for (const [row, tol] of Object.entries(TOL_DEFAULT)) {
      for (const lado of ["min", "max"]) {
        const f = FE20_TEOR_GRANUL_MARSHALL.formulas.find((x) => x.id === `FE20_gr_ft_${lado}_${row}`);
        // expressão de antes da S3a.7: o número da Tab. 3 embutido no lugar do lim_*
        const antiga = (f?.formula_expr ?? "").replaceAll(`lim_gr_ft_tol_${row}`, String(tol));
        expect(antiga).not.toContain("lim_gr_ft_tol_");
        const esperado = tryEvaluate(antiga, {
          [`gr_proj_passando_${row}`]: r[`gr_proj_passando_${row}`],
          faixa_granulometrica: "B_19",
        });
        expect([row, lado, r[`gr_ft_${lado}_${row}`]]).toEqual([row, lado, esperado]);
      }
    }
    expect(r.gr_status_faixa).toBe(1);
  });

  it("os defaults do catálogo vêm da mesma lista TOLERANCIA_031 do schema", () => {
    const d = LIMITE_NORMATIVO_DEFAULTS.faixa_trabalho;
    for (const [row, tol] of Object.entries(TOL_DEFAULT)) expect(d[`tol_${row}`]).toBe(tol);
  });

  it("alterar lim_gr_ft_tol_4 muda gr_ft_min_4/max_4 e o gr_status_faixa", () => {
    const base = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...nominal, ...limsDefault });
    const apertado = calcular(FE20_TEOR_GRANUL_MARSHALL, { ...nominal, ...limsDefault, lim_gr_ft_tol_4: 0 });
    expect(apertado.gr_ft_min_4).toBe(apertado.gr_proj_passando_4);
    expect(apertado.gr_ft_max_4).toBe(apertado.gr_proj_passando_4);
    expect(saidas(apertado)).not.toEqual(saidas(base));
    // mistura 49 % passante vs. projeto 49 %: tolerância 0 com desvio de 1 pp reprova
    const desviada = calcular(FE20_TEOR_GRANUL_MARSHALL, withGR({ ...nominal, ...limsDefault, lim_gr_ft_tol_4: 0 }, { "4": 49 }));
    expect(desviada.gr_status_faixa).toBe(0);
    const frouxo = calcular(FE20_TEOR_GRANUL_MARSHALL, withGR({ ...nominal, ...limsDefault, lim_gr_ft_tol_4: 20 }, { "4": 40 }));
    expect(frouxo.gr_status_faixa).toBe(1);
    const padrao = calcular(FE20_TEOR_GRANUL_MARSHALL, withGR({ ...nominal, ...limsDefault }, { "4": 40 }));
    expect(padrao.gr_status_faixa).toBe(0);
  });

  it("sem o lim_gr_ft_tol_* no contexto, gr_ft_* sai null (como os demais lim_*)", () => {
    const { lim_gr_ft_tol_4: _omit, ...resto } = { ...nominal, ...limsDefault } as Record<string, unknown>;
    const r2 = calcular(FE20_TEOR_GRANUL_MARSHALL, resto as typeof nominal);
    expect(r2.gr_ft_min_4).toBeNull();
    expect(r2.gr_ft_max_4).toBeNull();
    expect(r2.gr_status_faixa).toBeNull();
  });
});
