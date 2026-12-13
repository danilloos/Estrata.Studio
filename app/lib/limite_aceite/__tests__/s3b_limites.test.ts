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

/** T-227 S3b.1 (DECISÃO-57): limites da FE04 por camada. */
const CAMADAS = ["corpo_aterro", "camada_final", "subleito_reforco", "sub_base", "base"] as const;

describe("T-227 S3b.1 — limites da FE04 (compactação in situ)", () => {
  it("LIMITE_TIPOS tem gc_solo e umidade_compactacao (24 tipos desde a S3d.1)", () => {
    expect(LIMITE_TIPOS as readonly string[]).toContain("gc_solo");
    expect(LIMITE_TIPOS as readonly string[]).toContain("umidade_compactacao");
    expect(LIMITE_TIPOS).toHaveLength(30);
  });

  it("gc_solo: 5 campos <camada>_min_pct, direção min, schema aceita o default", () => {
    const t = "gc_solo" as const;
    expect(Object.keys(LIMITE_NORMATIVO_DEFAULTS[t]).sort()).toEqual(CAMADAS.map((c) => `${c}_min_pct`).sort());
    for (const c of CAMADAS) {
      expect(CAMPO_DIRECAO[t][`${c}_min_pct`]).toBe("min");
      const p = LIMITE_PARAMETROS.find((x) => x.tipo === t && x.campo === `${c}_min_pct`);
      expect(p?.fe_code).toBe("FE04");
      expect(p?.lim).toBe(`lim_gc_solo_${c}_min_pct`);
      expect(p?.unidade).toBe("%");
      expect(p?.tipo_criterio).toBe("minimo");
      expect(p?.ambito).toBe("campo");
      expect(LIMITE_CAMPOS_LABEL[`${c}_min_pct`]).toBeTruthy();
    }
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO[t].safeParse(LIMITE_NORMATIVO_DEFAULTS[t]).success).toBe(true);
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO[t].safeParse({ ...LIMITE_NORMATIVO_DEFAULTS[t], base_min_pct: 0 }).success).toBe(false);
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO[t].safeParse({ ...LIMITE_NORMATIVO_DEFAULTS[t], base_min_pct: 200 }).success).toBe(false);
  });

  it("umidade_compactacao: 10 campos abaixo/acima, direção max, schema aceita o default", () => {
    const t = "umidade_compactacao" as const;
    const campos = CAMADAS.flatMap((c) => [`${c}_abaixo_pp`, `${c}_acima_pp`]);
    expect(Object.keys(LIMITE_NORMATIVO_DEFAULTS[t]).sort()).toEqual([...campos].sort());
    for (const c of CAMADAS) {
      for (const lado of ["abaixo", "acima"] as const) {
        const campo = `${c}_${lado}_pp`;
        // folga menor = faixa mais estreita = mais exigente
        expect(CAMPO_DIRECAO[t][campo]).toBe("max");
        const p = LIMITE_PARAMETROS.find((x) => x.tipo === t && x.campo === campo);
        expect(p?.fe_code).toBe("FE04");
        expect(p?.lim).toBe(`lim_umid_comp_${c}_${lado}_pp`);
        expect(p?.unidade).toBe("pp");
        expect(p?.tipo_criterio).toBe("faixa");
        expect(LIMITE_CAMPOS_LABEL[campo]).toBeTruthy();
      }
    }
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO[t].safeParse(LIMITE_NORMATIVO_DEFAULTS[t]).success).toBe(true);
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO[t].safeParse({ ...LIMITE_NORMATIVO_DEFAULTS[t], base_abaixo_pp: -1 }).success).toBe(false);
    // folga 0 p.p. é válida (faixa colada na ótima)
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO[t].safeParse({ ...LIMITE_NORMATIVO_DEFAULTS[t], base_abaixo_pp: 0, base_acima_pp: 0 }).success).toBe(true);
  });

  it("rótulos e norma citam a ES de cada camada", () => {
    for (const t of ["gc_solo", "umidade_compactacao"] as const) {
      expect(LIMITE_TIPO_LABEL[t]).toMatch(/FE04/);
      for (const es of ["108", "138", "139", "141"]) expect(LIMITE_TIPO_NORMA[t]).toContain(`DNIT ${es}`);
    }
    for (const p of LIMITE_PARAMETROS.filter((x) => x.tipo === "gc_solo" || x.tipo === "umidade_compactacao")) {
      expect(p.norma).toMatch(/DNIT/);
    }
  });

  it("camposFrouxos: GC menor e faixa mais larga frouxam; mais estreita não", () => {
    const gc = LIMITE_NORMATIVO_DEFAULTS.gc_solo;
    expect(camposFrouxos("gc_solo", { ...gc, base_min_pct: gc.base_min_pct - 1 })).toEqual(["base_min_pct"]);
    expect(camposFrouxos("gc_solo", { ...gc, base_min_pct: gc.base_min_pct + 1 })).toEqual([]);
    const u = LIMITE_NORMATIVO_DEFAULTS.umidade_compactacao;
    expect(camposFrouxos("umidade_compactacao", { sub_base_abaixo_pp: u.sub_base_abaixo_pp + 1, sub_base_acima_pp: u.sub_base_acima_pp - 0.5 })).toEqual(["sub_base_abaixo_pp"]);
  });
});
