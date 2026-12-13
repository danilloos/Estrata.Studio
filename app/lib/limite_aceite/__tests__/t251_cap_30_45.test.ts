import { describe, it, expect } from "vitest";
import {
  CAMPO_DIRECAO,
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_PARAMETROS,
  LIMITE_TIPOS,
  LIMITE_TIPO_LABEL,
  LIMITE_TIPO_NORMA,
  LIMITE_VALORES_SCHEMA_BY_TIPO,
} from "../schema";
import { limsDaFicha } from "../ficha_lims";
import { calcular, getSpec } from "@/lib/domain/ficha_catalogo/_helpers";

/** T-251: CAP 30/45, DNIT 095/2006-EM Tab. 1 (coluna 30/45). Brookfield SP21 20 rpm. */
const ESPERADO: Record<string, number> = {
  visc_135_min_cp: 374,
  visc_150_min_cp: 203,
  visc_177_min_cp: 76,
  visc_177_max_cp: 285,
  fulgor_min_c: 235,
  pen_retida_min_pct: 60,
  duct_rtfot_min_cm: 10,
  pen_min_dmm: 30,
  pen_max_dmm: 45,
  duct_min_cm: 60,
  pa_min_c: 46 + 6,
  pa_max_c: 1000,
  ist_min: -1.5,
  ist_max: 0.7,
  perda_massa_max_pct: 0.5,
  delta_pa_rtfot_max_c: 8,
};

describe("T-251 — limites do CAP 30/45", () => {
  it("é o 25º tipo, com rótulo e norma", () => {
    expect(LIMITE_TIPOS as readonly string[]).toContain("cap_30_45");
    expect(LIMITE_TIPOS).toHaveLength(30);
    expect(LIMITE_TIPO_LABEL.cap_30_45).toMatch(/FE17.*30\/45/);
    expect(LIMITE_TIPO_NORMA.cap_30_45).toMatch(/DNIT 095\/2006-EM Tab\. 1 \(CAP 30\/45\)/);
  });

  it("defaults da DNIT 095 Tab. 1, coluna 30/45", () => {
    expect(LIMITE_NORMATIVO_DEFAULTS.cap_30_45).toEqual(ESPERADO);
  });

  it("mesmos campos e mesma direção do CAP 50/70; schema aceita o default", () => {
    expect(Object.keys(LIMITE_NORMATIVO_DEFAULTS.cap_30_45).sort()).toEqual(
      Object.keys(LIMITE_NORMATIVO_DEFAULTS.cap_50_70).sort()
    );
    expect(CAMPO_DIRECAO.cap_30_45).toEqual(CAMPO_DIRECAO.cap_50_70);
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO.cap_30_45.safeParse(ESPERADO).success).toBe(true);
    // faixa coerente: penetração mínima acima da máxima é recusada
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO.cap_30_45.safeParse({ ...ESPERADO, pen_min_dmm: 46 }).success).toBe(false);
  });

  it("cada campo vira parâmetro da FE17 com prefixo lim_cap3045_", () => {
    for (const campo of Object.keys(ESPERADO)) {
      const p = LIMITE_PARAMETROS.find((x) => x.tipo === "cap_30_45" && x.campo === campo);
      expect(p?.lim, campo).toBe(`lim_cap3045_${campo}`);
      expect(p?.fe_code).toBe("FE17");
      expect(p?.ambito).toBe("laboratorio");
    }
  });
});

describe("T-251 — FE17, variante CAP 30/45", () => {
  it("FE17 base lê só lim_cap5070_; variante lê só lim_cap3045_", () => {
    const base = limsDaFicha("FE17");
    expect(base.length).toBeGreaterThan(0);
    expect(base.every((l) => l.startsWith("lim_cap5070_"))).toBe(true);
    const v = limsDaFicha("FE17", "cap_30_45");
    expect(v.length).toBe(base.length);
    expect(v.every((l) => l.startsWith("lim_cap3045_"))).toBe(true);
  });

  it("variante desconhecida cai no CAP 50/70; outras fichas ignoram a variante", () => {
    expect(limsDaFicha("FE17", "xyz")).toEqual(limsDaFicha("FE17"));
    expect(limsDaFicha("FE20", "b_19")).toEqual(limsDaFicha("FE20"));
  });

  it("a spec resolvida não cita lim_cap5070_ em lugar nenhum", () => {
    const spec = getSpec("FE17", "cap_30_45");
    expect(spec).not.toBeNull();
    expect(JSON.stringify(spec!.formulas)).not.toContain("lim_cap5070_");
    expect(JSON.stringify(spec!.formulas)).toContain("lim_cap3045_pen_min_dmm");
  });

  it("penetração 40 passa no 30/45; 60 reprova (e passaria no 50/70)", () => {
    const lim = (prefixo: string, d: Record<string, number>) =>
      Object.fromEntries(Object.entries(d).map(([k, v]) => [`${prefixo}${k}`, v]));
    const lims3045 = lim("lim_cap3045_", ESPERADO);
    const spec = getSpec("FE17", "cap_30_45")!;
    const ok = calcular(spec, { ...lims3045, penetracao_r1: 40, penetracao_r2: 40, penetracao_r3: 40 });
    const ruim = calcular(spec, { ...lims3045, penetracao_r1: 60, penetracao_r2: 60, penetracao_r3: 60 });
    expect(ok.pen_status).toBe(1);
    expect(ruim.pen_status).toBe(0);
  });
});
