import { describe, it, expect } from "vitest";
import {
  CAMPO_DIRECAO,
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_PARAMETROS,
  LIMITE_TIPOS,
  LIMITE_TIPO_LABEL,
  LIMITE_VALORES_SCHEMA_BY_TIPO,
  LIMITE_CAMPOS_LABEL,
} from "../schema";
import { limsDaFicha } from "../ficha_lims";
import { OVERRIDES_EXEMPLO } from "./_corporativo_exemplo";
import { calcular } from "@/lib/domain/ficha_catalogo/_helpers";
import { FE22_SONDA_ROTATIVA } from "@/lib/domain/ficha_catalogo/FE22_sonda_rotativa";

/** T-252: Vv de campo (testemunho, pela Gmm). Norma sem limite; o limite corporativo de exemplo fixa 3 a 8 %. */
describe("T-252 — limite de Vv de campo (vv_campo)", () => {
  it("é um tipo novo, com rótulo", () => {
    expect(LIMITE_TIPOS as readonly string[]).toContain("vv_campo");
    expect(LIMITE_TIPO_LABEL.vv_campo).toMatch(/FE22.*Vv/);
  });

  it("a norma não fixa Vv de campo: default sem limite (0 a 100 %)", () => {
    expect(LIMITE_NORMATIVO_DEFAULTS.vv_campo).toEqual({ vv_min_pct: 0, vv_max_pct: 100 });
    expect(CAMPO_DIRECAO.vv_campo).toEqual({ vv_min_pct: "min", vv_max_pct: "max" });
    expect(LIMITE_CAMPOS_LABEL.vv_min_pct).toBeTruthy();
    expect(LIMITE_CAMPOS_LABEL.vv_max_pct).toBeTruthy();
  });

  it("schema aceita 3–8 e recusa mínimo acima do máximo ou fora de 0–100", () => {
    const s = LIMITE_VALORES_SCHEMA_BY_TIPO.vv_campo;
    expect(s.safeParse({ vv_min_pct: 3, vv_max_pct: 8 }).success).toBe(true);
    expect(s.safeParse({ vv_min_pct: 9, vv_max_pct: 8 }).success).toBe(false);
    expect(s.safeParse({ vv_min_pct: -1, vv_max_pct: 8 }).success).toBe(false);
    expect(s.safeParse({ vv_min_pct: 3, vv_max_pct: 101 }).success).toBe(false);
  });

  it("parâmetros da FE22, em campo, lim_vvcampo_*", () => {
    for (const [campo, lim] of [
      ["vv_min_pct", "lim_vvcampo_min_pct"],
      ["vv_max_pct", "lim_vvcampo_max_pct"],
    ]) {
      const p = LIMITE_PARAMETROS.find((x) => x.tipo === "vv_campo" && x.campo === campo);
      expect(p?.lim).toBe(lim);
      expect(p?.fe_code).toBe("FE22");
      expect(p?.ambito).toBe("campo");
    }
    expect(limsDaFicha("FE22")).toContain("lim_vvcampo_min_pct");
    expect(limsDaFicha("FE22")).toContain("lim_vvcampo_max_pct");
  });

  it("limite corporativo de exemplo: Vv 3 a 8 %, aceito pelo schema", () => {
    const o = OVERRIDES_EXEMPLO.find((x) => x.tipo === "vv_campo");
    expect(o?.item).toBe("EX-14");
    expect(o?.valores).toEqual({ vv_min_pct: 3, vv_max_pct: 8 });
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO.vv_campo.safeParse(o?.valores).success).toBe(true);
  });
});

describe("T-252 — FE22: vv_status", () => {
  // Gmb de campo = 2,35 (cilindro) e Gmm variável: Vv = (1 − 2,35/Gmm) × 100.
  const base = { metodo_gc: "CP_EXTRAIDO", cp_massa_ar: 1175, cp_massa_ssd: 1180, cp_massa_imersa: 680 };
  const lims = { lim_vvcampo_min_pct: 3, lim_vvcampo_max_pct: 8 };

  it("Vv de 4,08 % passa; 2,0 % e 9,0 % reprovam", () => {
    expect(calcular(FE22_SONDA_ROTATIVA, { ...base, densidade_maxima_teorica_gmm: 2.45, ...lims }).vv_status).toBe(1);
    expect(calcular(FE22_SONDA_ROTATIVA, { ...base, densidade_maxima_teorica_gmm: 2.398, ...lims }).vv_status).toBe(0);
    expect(calcular(FE22_SONDA_ROTATIVA, { ...base, densidade_maxima_teorica_gmm: 2.58, ...lims }).vv_status).toBe(0);
  });

  it("nos extremos (3 % e 8 %) passa", () => {
    // Gmm tal que Vv = 3 % → 2,35 / 0,97; Vv = 8 % → 2,35 / 0,92 (arredondado em 2 casas no teste de borda via 1 casa decimal)
    const vv = (gmm: number) => calcular(FE22_SONDA_ROTATIVA, { ...base, densidade_maxima_teorica_gmm: gmm, ...lims });
    expect(vv(2.35 / 0.97).vv_status).toBe(1);
    expect(vv(2.35 / 0.92).vv_status).toBe(1);
  });

  it("sem Gmm (Vv nulo) ou sem limite: status nulo, nunca 0", () => {
    expect(calcular(FE22_SONDA_ROTATIVA, { ...base, ...lims }).vv_status).toBeNull();
    expect(calcular(FE22_SONDA_ROTATIVA, { ...base, densidade_maxima_teorica_gmm: 2.45 }).vv_status).toBeNull();
  });

  it("vv_status é saída principal da ficha", () => {
    expect(FE22_SONDA_ROTATIVA.outputs_principais).toContain("vv_status");
  });
});
