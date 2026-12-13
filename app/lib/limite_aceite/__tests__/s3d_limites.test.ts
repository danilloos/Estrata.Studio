import { describe, it, expect } from "vitest";
import {
  CAMPO_DIRECAO,
  LIMITE_CAMPOS_LABEL,
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_PARAMETROS,
  LIMITE_TIPOS,
  LIMITE_TIPO_LABEL,
  LIMITE_TIPO_NORMA,
  LIMITE_VALORES_SCHEMA_BY_TIPO,
  camposFrouxos,
} from "../schema";

/** T-227 S3d.1 (DECISÃO-59/60): limites dos ligantes. [tipo, campo, default, direção, lim, ficha] */
type Linha = readonly [string, string, number, "min" | "max", string, string];

const CAP5070: Linha[] = [
  ["cap_50_70", "visc_135_min_cp", 274, "min", "lim_cap5070_visc_135_min_cp", "FE17"],
  ["cap_50_70", "visc_150_min_cp", 112, "min", "lim_cap5070_visc_150_min_cp", "FE17"],
  ["cap_50_70", "visc_177_min_cp", 57, "min", "lim_cap5070_visc_177_min_cp", "FE17"],
  ["cap_50_70", "visc_177_max_cp", 285, "max", "lim_cap5070_visc_177_max_cp", "FE17"],
  ["cap_50_70", "fulgor_min_c", 235, "min", "lim_cap5070_fulgor_min_c", "FE17"],
  ["cap_50_70", "pen_retida_min_pct", 55, "min", "lim_cap5070_pen_retida_min_pct", "FE17"],
  ["cap_50_70", "duct_rtfot_min_cm", 20, "min", "lim_cap5070_duct_rtfot_min_cm", "FE17"],
  ["cap_50_70", "pen_min_dmm", 50, "min", "lim_cap5070_pen_min_dmm", "FE17"],
  ["cap_50_70", "pen_max_dmm", 70, "max", "lim_cap5070_pen_max_dmm", "FE17"],
  ["cap_50_70", "duct_min_cm", 60, "min", "lim_cap5070_duct_min_cm", "FE17"],
  ["cap_50_70", "pa_min_c", 46, "min", "lim_cap5070_pa_min_c", "FE17"],
  ["cap_50_70", "pa_max_c", 1000, "max", "lim_cap5070_pa_max_c", "FE17"],
  ["cap_50_70", "ist_min", -1.5, "min", "lim_cap5070_ist_min", "FE17"],
  ["cap_50_70", "ist_max", 0.7, "max", "lim_cap5070_ist_max", "FE17"],
  ["cap_50_70", "perda_massa_max_pct", 0.5, "max", "lim_cap5070_perda_massa_max_pct", "FE17"],
  ["cap_50_70", "delta_pa_rtfot_max_c", 8, "max", "lim_cap5070_delta_pa_rtfot_max_c", "FE17"],
];

const CAP6085: Linha[] = [
  ["cap_polimero_60_85", "visc_135_max_cp", 3000, "max", "lim_cap6085_visc_135_max_cp", "FE15"],
  ["cap_polimero_60_85", "visc_150_max_cp", 2000, "max", "lim_cap6085_visc_150_max_cp", "FE15"],
  ["cap_polimero_60_85", "visc_177_max_cp", 1000, "max", "lim_cap6085_visc_177_max_cp", "FE15"],
  ["cap_polimero_60_85", "pen_min_dmm", 40, "min", "lim_cap6085_pen_min_dmm", "FE15"],
  ["cap_polimero_60_85", "pen_max_dmm", 70, "max", "lim_cap6085_pen_max_dmm", "FE15"],
  ["cap_polimero_60_85", "pa_min_c", 60, "min", "lim_cap6085_pa_min_c", "FE15"],
  ["cap_polimero_60_85", "rec_elastica_min_pct", 85, "min", "lim_cap6085_rec_elastica_min_pct", "FE15"],
  ["cap_polimero_60_85", "fulgor_min_c", 235, "min", "lim_cap6085_fulgor_min_c", "FE15"],
  ["cap_polimero_60_85", "separacao_fase_max_c", 5, "max", "lim_cap6085_separacao_fase_max_c", "FE15"],
  ["cap_polimero_60_85", "pen_retida_min_pct", 60, "min", "lim_cap6085_pen_retida_min_pct", "FE15"],
  ["cap_polimero_60_85", "delta_pa_rtfot_min_c", -5, "min", "lim_cap6085_delta_pa_rtfot_min_c", "FE15"],
  ["cap_polimero_60_85", "delta_pa_rtfot_max_c", 7, "max", "lim_cap6085_delta_pa_rtfot_max_c", "FE15"],
  ["cap_polimero_60_85", "rec_elastica_retida_min_pct", 80, "min", "lim_cap6085_rec_elastica_retida_min_pct", "FE15"],
  ["cap_polimero_60_85", "perda_massa_max_pct", 1, "max", "lim_cap6085_perda_massa_max_pct", "FE15"],
];

const AB: Linha[] = [
  ["asfalto_borracha", "visc_175_min_cp_ab8", 800, "min", "lim_ab_visc_175_min_cp_ab8", "FE14"],
  ["asfalto_borracha", "visc_175_max_cp_ab8", 2000, "max", "lim_ab_visc_175_max_cp_ab8", "FE14"],
  ["asfalto_borracha", "visc_175_min_cp_ab22", 2200, "min", "lim_ab_visc_175_min_cp_ab22", "FE14"],
  ["asfalto_borracha", "visc_175_max_cp_ab22", 4000, "max", "lim_ab_visc_175_max_cp_ab22", "FE14"],
  ["asfalto_borracha", "pa_min_c_ab8", 55, "min", "lim_ab_pa_min_c_ab8", "FE14"],
  ["asfalto_borracha", "pa_min_c_ab22", 57, "min", "lim_ab_pa_min_c_ab22", "FE14"],
  ["asfalto_borracha", "rec_elastica_min_pct_ab8", 50, "min", "lim_ab_rec_elastica_min_pct_ab8", "FE14"],
  ["asfalto_borracha", "rec_elastica_min_pct_ab22", 55, "min", "lim_ab_rec_elastica_min_pct_ab22", "FE14"],
  ["asfalto_borracha", "delta_pa_rtfot_max_c", 10, "max", "lim_ab_delta_pa_rtfot_max_c", "FE14"],
  ["asfalto_borracha", "fulgor_min_c", 235, "min", "lim_ab_fulgor_min_c", "FE14"],
  ["asfalto_borracha", "separacao_fase_max_c", 9, "max", "lim_ab_separacao_fase_max_c", "FE14"],
  ["asfalto_borracha", "pen_retida_min_pct", 55, "min", "lim_ab_pen_retida_min_pct", "FE14"],
  ["asfalto_borracha", "rec_elastica_rtfot_min_pct", 100, "min", "lim_ab_rec_elastica_rtfot_min_pct", "FE14"],
  ["asfalto_borracha", "perda_massa_max_pct", 1, "max", "lim_ab_perda_massa_max_pct", "FE14"],
  ["asfalto_borracha", "pen_min_dmm", 30, "min", "lim_ab_pen_min_dmm", "FE14"],
  ["asfalto_borracha", "pen_max_dmm", 70, "max", "lim_ab_pen_max_dmm", "FE14"],
];

const TODAS = [...CAP5070, ...CAP6085, ...AB];
const TIPOS_NOVOS = ["cap_50_70", "cap_polimero_60_85", "asfalto_borracha"] as const;

describe("T-227 S3d — teto do PA: temperatura real ou o sentinela, nada no meio", () => {
  it.each([[54, true], [400, true], [1000, true], [540, false], [999, false]])("pa_max_c %s → %s", (v, ok) => {
    const r = LIMITE_VALORES_SCHEMA_BY_TIPO.cap_50_70.safeParse({ ...LIMITE_NORMATIVO_DEFAULTS.cap_50_70, pa_max_c: v });
    expect(r.success).toBe(ok);
  });
});

describe("T-227 S3d — faixa coerente (mínimo ≤ máximo)", () => {
  const casos: [keyof typeof LIMITE_VALORES_SCHEMA_BY_TIPO, string, string][] = [
    ["cap_50_70", "pen_min_dmm", "pen_max_dmm"],
    ["cap_50_70", "pa_min_c", "pa_max_c"],
    ["cap_50_70", "ist_min", "ist_max"],
    ["cap_50_70", "visc_177_min_cp", "visc_177_max_cp"],
    ["cap_polimero_60_85", "delta_pa_rtfot_min_c", "delta_pa_rtfot_max_c"],
    ["asfalto_borracha", "visc_175_min_cp_ab8", "visc_175_max_cp_ab8"],
    ["asfalto_borracha", "visc_175_min_cp_ab22", "visc_175_max_cp_ab22"],
  ];
  it.each(casos)("%s recusa %s > %s", (tipo, min, max) => {
    const d = LIMITE_NORMATIVO_DEFAULTS[tipo] as Record<string, number>;
    const r = LIMITE_VALORES_SCHEMA_BY_TIPO[tipo].safeParse({ ...d, [min]: d[max] + 1 });
    expect(r.success).toBe(false);
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO[tipo].safeParse(d).success).toBe(true);
  });
});

describe("T-227 S3d.1 — limites dos ligantes", () => {
  it("LIMITE_TIPOS tem os 3 tipos novos (24 tipos)", () => {
    for (const t of TIPOS_NOVOS) expect(LIMITE_TIPOS as readonly string[]).toContain(t);
    expect(LIMITE_TIPOS).toHaveLength(30);
  });

  it.each(TODAS)("%s.%s: default %s, direção %s, lim %s, ficha %s", (tipo, campo, def, dir, lim, fe) => {
    const t = tipo as (typeof TIPOS_NOVOS)[number];
    expect(LIMITE_NORMATIVO_DEFAULTS[t][campo]).toBe(def);
    expect(CAMPO_DIRECAO[t][campo]).toBe(dir);
    expect(LIMITE_CAMPOS_LABEL[campo], campo).toBeTruthy();
    const p = LIMITE_PARAMETROS.find((x) => x.tipo === t && x.campo === campo);
    expect(p?.lim).toBe(lim);
    expect(p?.fe_code).toBe(fe);
    expect(p?.ambito).toBe("laboratorio");
    expect(p?.norma).toMatch(/DNIT/);
  });

  it("cada tipo novo tem exatamente os campos esperados e schema aceita o default", () => {
    const porTipo: Record<string, Linha[]> = { cap_50_70: CAP5070, cap_polimero_60_85: CAP6085, asfalto_borracha: AB };
    for (const t of TIPOS_NOVOS) {
      expect(Object.keys(LIMITE_NORMATIVO_DEFAULTS[t]).sort()).toEqual(porTipo[t].map((l) => l[1]).sort());
      expect(LIMITE_VALORES_SCHEMA_BY_TIPO[t].safeParse(LIMITE_NORMATIVO_DEFAULTS[t]).success).toBe(true);
      expect(LIMITE_TIPO_LABEL[t]).toMatch(/FE1[457]/);
    }
  });

  it("schema aceita IST e delta_pa negativos e recusa campo fora do intervalo", () => {
    const cap = LIMITE_VALORES_SCHEMA_BY_TIPO.cap_50_70;
    expect(cap.safeParse({ ...LIMITE_NORMATIVO_DEFAULTS.cap_50_70, ist_min: -2 }).success).toBe(true);
    expect(cap.safeParse({ ...LIMITE_NORMATIVO_DEFAULTS.cap_50_70, fulgor_min_c: -1 }).success).toBe(false);
    expect(cap.safeParse({ ...LIMITE_NORMATIVO_DEFAULTS.cap_50_70, fulgor_min_c: Number.NaN }).success).toBe(false);
    const pol = LIMITE_VALORES_SCHEMA_BY_TIPO.cap_polimero_60_85;
    expect(pol.safeParse({ ...LIMITE_NORMATIVO_DEFAULTS.cap_polimero_60_85, delta_pa_rtfot_min_c: -6 }).success).toBe(true);
  });

  it("camposFrouxos: afrouxar mín (menor) ou máx (maior) frouxa; apertar não", () => {
    const d = LIMITE_NORMATIVO_DEFAULTS.asfalto_borracha;
    expect(camposFrouxos("asfalto_borracha", { fulgor_min_c: d.fulgor_min_c - 1, separacao_fase_max_c: d.separacao_fase_max_c + 1 }).sort()).toEqual([
      "fulgor_min_c",
      "separacao_fase_max_c",
    ]);
    expect(camposFrouxos("asfalto_borracha", { fulgor_min_c: d.fulgor_min_c + 1, separacao_fase_max_c: d.separacao_fase_max_c - 1 })).toEqual([]);
    const c = LIMITE_NORMATIVO_DEFAULTS.cap_50_70;
    expect(camposFrouxos("cap_50_70", { ist_min: c.ist_min - 0.1, ist_max: c.ist_max - 0.1 })).toEqual(["ist_min"]);
  });
});
