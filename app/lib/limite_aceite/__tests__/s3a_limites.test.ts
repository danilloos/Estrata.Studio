import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import {
  LIMITE_TIPO_NORMA,
  CAMPO_DIRECAO,
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_PARAMETROS,
  LIMITE_TIPOS,
  LIMITE_VALORES_SCHEMA_BY_TIPO,
  camposFrouxos,
} from "../schema";

/** T-227 S3a.1 — (tipo, campo, default, direção, lim, fe_code) dos campos novos ou alterados. */
const NOVOS: ReadonlyArray<readonly [string, string, number, "min" | "max", string, string]> = [
  ["temperatura_mistura", "tol_c", 5, "max", "lim_temp_mistura_tol_c", "FE18"],
  ["temperatura_mistura", "compactacao_min_c", 145, "min", "lim_temp_mistura_min_c", "FE21"],
  ["temperatura_mistura", "teto_sem_alvo_c", 177, "max", "lim_temp_mistura_teto_sem_alvo_c", "FE18"],
  ["faixa_temperatura", "ambiente_min_c", 10, "min", "lim_temp_superficie_min_c", "FE21"],
  ["faixa_temperatura", "ambiente_min_fino_c", 15, "min", "lim_temp_superficie_min_fino_c", "FE21"],
  ["faixa_temperatura", "espessura_fina_cm", 3, "min", "lim_temp_superficie_espessura_fina_cm", "FE21"],
  ["umidade_mistura", "max_pct", 0.3, "max", "lim_umid_mistura_max_pct", "FE18"],
  ["umidade_mistura", "max_pct_basaltico", 0.3, "max", "lim_umid_mistura_max_pct_basaltico", "FE18"],
  ["filer_betume", "filer_min", 0.6, "min", "lim_filer_betume_min", "FE20"],
  ["filer_betume", "filer_max", 1.6, "max", "lim_filer_betume_max", "FE20"],
  ["marshall_cp", "absorcao_max_pct", 2, "max", "lim_ms_absorcao_max_pct", "FE20"],
  ["marshall_cp", "espessura_min_mm", 61, "min", "lim_ms_espessura_min_mm", "FE20"],
  ["marshall_cp", "espessura_max_mm", 66, "max", "lim_ms_espessura_max_mm", "FE20"],
  ["marshall_cp", "estab_min_kn", 4.903, "min", "lim_ms_estab_min_kn", "FE20"],
  ["marshall_cp", "fluxo_min_mm", 2, "min", "lim_ms_fluxo_min_mm", "FE20"],
  ["marshall_cp", "fluxo_max_mm", 4, "max", "lim_ms_fluxo_max_mm", "FE20"],
  ["tolerancia_densidade", "gmm_replicas_max", 0.02, "max", "lim_gmm_replicas_max", "FE34"],
  ["tolerancia_densidade", "gmb_grupo_max", 0.02, "max", "lim_gmb_grupo_max", "FE20"],
  ["tolerancia_densidade", "calibracao_densimetro_max", 0.04, "max", "lim_calib_densimetro_max_gcm3", "FE33"],
  ["iri", "novo_max_m_km", 1.9, "max", "lim_iri_novo_max_m_km", "FE24"],
  ["iri", "restauracao_max_m_km", 2.4, "max", "lim_iri_restauracao_max_m_km", "FE24"],
];

describe("T-227 S5.2 — texto de norma não confunde política do cliente com norma", () => {
  it("rt_minima: a norma é só DNIT 031 (0,65 MPa); asfalto 10 é do cliente", () => {
    expect(LIMITE_TIPO_NORMA.rt_minima).toContain("0,65");
    expect(LIMITE_TIPO_NORMA.rt_minima).not.toMatch(/asfalto 10/);
  });
  it("dui_rrt: norma 70 %, sem o texto antigo 0,70 da política", () => {
    expect(LIMITE_NORMATIVO_DEFAULTS.dui_rrt.rrt_min_percent).toBe(70);
    expect(readFileSync(resolve(__dirname, "../schema.ts"), "utf8")).not.toMatch(/maior entre 0,70/);
  });
});

describe("T-227 S3a.1 — limites de asfalto", () => {
  it("LIMITE_TIPOS tem os 5 tipos novos", () => {
    for (const t of ["umidade_mistura", "filer_betume", "marshall_cp", "tolerancia_densidade", "iri"]) {
      expect(LIMITE_TIPOS as readonly string[]).toContain(t);
    }
    // S3a.7 (0123): 19º tipo, faixa_trabalho; S3b.1 (0124): +gc_solo, +umidade_compactacao
    expect(LIMITE_TIPOS).toHaveLength(30); // S3d.1 (0125): +cap_50_70, +cap_polimero_60_85, +asfalto_borracha
  });

  it.each(NOVOS)("%s.%s: default %s, direção %s, lim %s, ficha %s", (tipo, campo, def, dir, lim, fe) => {
    const t = tipo as (typeof LIMITE_TIPOS)[number];
    expect(LIMITE_NORMATIVO_DEFAULTS[t][campo]).toBe(def);
    expect(CAMPO_DIRECAO[t][campo]).toBe(dir);
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO[t].safeParse(LIMITE_NORMATIVO_DEFAULTS[t]).success).toBe(true);
    const p = LIMITE_PARAMETROS.find((x) => x.tipo === tipo && x.campo === campo);
    expect(p, `${tipo}.${campo}`).toBeDefined();
    expect(p?.lim).toBe(lim);
    expect(p?.fe_code).toBe(fe);
  });

  it("temperatura_mistura perdeu min_c/max_c", () => {
    expect(Object.keys(LIMITE_NORMATIVO_DEFAULTS.temperatura_mistura).sort()).toEqual(["compactacao_min_c", "teto_sem_alvo_c", "tol_c"]);
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO.temperatura_mistura.safeParse({ min_c: 140, max_c: 170 }).success).toBe(false);
  });

  it("camposFrouxos: PA máx do CAP 50/70 (default 1000 = sem teto) não afrouxa o do tenant", () => {
    const tenant = { pa_max_c: 54 } as Record<string, number>;
    expect(camposFrouxos("cap_50_70", { pa_max_c: 60 }, tenant)).toEqual(["pa_max_c"]);
    expect(camposFrouxos("cap_50_70", { pa_max_c: 52 }, tenant)).toEqual([]);
    expect(camposFrouxos("cap_50_70", { pa_max_c: 60 })).toEqual([]); // norma: sem teto
  });

  it("camposFrouxos (C12): tolerância maior e mínimo menor frouxam", () => {
    expect(camposFrouxos("temperatura_mistura", { tol_c: 3, compactacao_min_c: 150, teto_sem_alvo_c: 170 })).toEqual([]);
    expect(camposFrouxos("temperatura_mistura", { tol_c: 5, compactacao_min_c: 145, teto_sem_alvo_c: 190 })).toEqual(["teto_sem_alvo_c"]);
    expect(camposFrouxos("temperatura_mistura", { tol_c: 8, compactacao_min_c: 140 })).toEqual(["tol_c", "compactacao_min_c"]);
    expect(camposFrouxos("iri", { novo_max_m_km: 2.0, restauracao_max_m_km: 2.0 })).toEqual(["novo_max_m_km"]);
    expect(camposFrouxos("marshall_cp", { estab_min_kn: 8, fluxo_min_mm: 2.5, fluxo_max_mm: 3.5 })).toEqual([]);
    expect(camposFrouxos("faixa_temperatura", { aplicacao_tol_c: 5, ambiente_min_c: 10, trafego_max_c: 46, espessura_fina_cm: 2 })).toEqual(["espessura_fina_cm"]);
  });

  it("faixa_temperatura aceita linha antiga sem os campos novos", () => {
    expect(
      LIMITE_VALORES_SCHEMA_BY_TIPO.faixa_temperatura.safeParse({ aplicacao_tol_c: 5, ambiente_min_c: 10, trafego_max_c: 46 }).success
    ).toBe(true);
  });
});
