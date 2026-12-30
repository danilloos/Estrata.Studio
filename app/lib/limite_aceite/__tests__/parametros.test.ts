import { describe, expect, it } from "vitest";
import {
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_PARAMETROS,
  LIMITE_TIPO_NORMA,
  LIMITE_TIPOS,
  CAMPO_DIRECAO,
} from "../schema";

/** (lim, tipo, campo) que os 4 leitores por ficha (apagados na T-227 S1.2) produziam. */
const GATES_ATUAIS: ReadonlyArray<readonly [string, string, string]> = [
  ["lim_vol_vv_rolamento_min", "volumetria_vv", "rolamento_min"],
  ["lim_vol_vv_rolamento_max", "volumetria_vv", "rolamento_max"],
  ["lim_vol_vv_binder_min", "volumetria_vv", "binder_min"],
  ["lim_vol_vv_binder_max", "volumetria_vv", "binder_max"],
  ["lim_vol_pbf_min", "volumetria_rbv", "min"],
  ["lim_vol_pbf_max", "volumetria_rbv", "max"],
  ["lim_vol_vam_tnm_9_5_vv3", "volumetria_vam", "tnm_9_5_vv3"],
  ["lim_vol_vam_tnm_9_5_vv4", "volumetria_vam", "tnm_9_5_vv4"],
  ["lim_vol_vam_tnm_9_5_vv5", "volumetria_vam", "tnm_9_5_vv5"],
  ["lim_vol_vam_tnm_12_5_vv3", "volumetria_vam", "tnm_12_5_vv3"],
  ["lim_vol_vam_tnm_12_5_vv4", "volumetria_vam", "tnm_12_5_vv4"],
  ["lim_vol_vam_tnm_12_5_vv5", "volumetria_vam", "tnm_12_5_vv5"],
  ["lim_vol_vam_tnm_19_vv3", "volumetria_vam", "tnm_19_vv3"],
  ["lim_vol_vam_tnm_19_vv4", "volumetria_vam", "tnm_19_vv4"],
  ["lim_vol_vam_tnm_19_vv5", "volumetria_vam", "tnm_19_vv5"],
  ["lim_vol_vam_tnm_25_vv3", "volumetria_vam", "tnm_25_vv3"],
  ["lim_vol_vam_tnm_25_vv4", "volumetria_vam", "tnm_25_vv4"],
  ["lim_vol_vam_tnm_25_vv5", "volumetria_vam", "tnm_25_vv5"],
  ["lim_tl_tolerancia_pct", "tolerancia_teor_contrato", "tolerancia_pct"],
  ["lim_vol_gc_min", "grau_compactacao", "gc_min_percent"],
  ["lim_vol_gc_max", "grau_compactacao", "gc_max_percent"],
  ["lim_rt_min_mpa", "rt_minima", "rt_min_mpa"],
  ["lim_dui_rrt_min", "dui_rrt", "rrt_min_percent"],
  ["lim_isc_aterro_corpo_min", "isc_expansao", "aterro_corpo_isc_min"],
  ["lim_exp_aterro_corpo_max", "isc_expansao", "aterro_corpo_exp_max"],
  ["lim_isc_aterro_camada_final_min", "isc_expansao", "aterro_camada_final_isc_min"],
  ["lim_exp_aterro_camada_final_max", "isc_expansao", "aterro_camada_final_exp_max"],
  ["lim_isc_reforco_min", "isc_expansao", "reforco_isc_min"],
  ["lim_exp_reforco_max", "isc_expansao", "reforco_exp_max"],
  ["lim_isc_sub_base_min", "isc_expansao", "sub_base_isc_min"],
  ["lim_exp_sub_base_max", "isc_expansao", "sub_base_exp_max"],
  ["lim_isc_base_min", "isc_expansao", "base_isc_min"],
  ["lim_exp_base_max", "isc_expansao", "base_exp_max"],
  ["lim_meta_gc_min", "meta_gc", "min_percent"],
  ["lim_tol_espessura_pct", "tolerancia_espessura", "tol_percent"],
];

describe("LIMITE_PARAMETROS", () => {
  it("tem exatamente uma entrada por (tipo, campo) de LIMITE_NORMATIVO_DEFAULTS", () => {
    const esperados = LIMITE_TIPOS.flatMap((tipo) =>
      Object.keys(LIMITE_NORMATIVO_DEFAULTS[tipo]).map((campo) => `${tipo}.${campo}`)
    ).sort();
    const reais = LIMITE_PARAMETROS.map((p) => `${p.tipo}.${p.campo}`).sort();
    expect(reais).toEqual(esperados);
  });

  it("cobre todo lim_* produzido pelos gates atuais com o mesmo (tipo, campo)", () => {
    for (const [lim, tipo, campo] of GATES_ATUAIS) {
      const p = LIMITE_PARAMETROS.find((x) => x.lim === lim);
      expect(p, lim).toBeDefined();
      expect([p?.tipo, p?.campo], lim).toEqual([tipo, campo]);
    }
  });

  // T-227 S3a.1: os `lim_*` novos (asfalto) saem de s3a_limites.test.ts; aqui só os gates atuais + os novos conhecidos.
  it("não repete lim", () => {
    const lims = LIMITE_PARAMETROS.flatMap((p) => (p.lim ? [p.lim] : []));
    expect(new Set(lims).size).toBe(lims.length);
    const atuais = GATES_ATUAIS.map((g) => g[0]);
    for (const l of atuais) expect(lims).toContain(l);
  });

  it("preenche os metadados e reusa a norma do tipo", () => {
    for (const p of LIMITE_PARAMETROS) {
      expect(p.fe_code, p.campo).toMatch(/^FE\d+$/);
      expect(p.ensaio.length, p.campo).toBeGreaterThan(0);
      expect(p.unidade.length, p.campo).toBeGreaterThan(0);
      expect(p.norma).toBe(LIMITE_TIPO_NORMA[p.tipo]);
    }
  });
});

it("temperatura da mistura: a tela diz que o valor é do sistema, sem citar norma", () => {
  expect(LIMITE_TIPO_NORMA.temperatura_mistura).toBe("Padrão do sistema, sem fonte confirmada");
});

describe("DECISÃO-53 f: tipo_criterio coerente com CAMPO_DIRECAO", () => {
  it("espessura_fina_cm: direção min (maior = mais restritivo) → critério mínimo", () => {
    const p = LIMITE_PARAMETROS.find((x) => x.campo === "espessura_fina_cm");
    expect(p?.tipo_criterio).toBe("minimo");
  });
  it("todo parâmetro minimo/maximo tem a mesma direção que CAMPO_DIRECAO", () => {
    for (const p of LIMITE_PARAMETROS) {
      if (p.tipo_criterio !== "minimo" && p.tipo_criterio !== "maximo") continue;
      const dir = CAMPO_DIRECAO[p.tipo][p.campo];
      if (!dir) continue;
      expect(p.tipo_criterio === "minimo" ? "min" : "max", `${p.tipo}.${p.campo}`).toBe(dir);
    }
  });
});
