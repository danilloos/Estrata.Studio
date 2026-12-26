import { vi, describe, it, expect, beforeEach } from "vitest";

const getLimiteEfetivoMock = vi.fn();
const lerLimitesMock = vi.fn(async () => []);

vi.mock("../queries", () => ({
  getLimiteEfetivo: (...args: unknown[]) => getLimiteEfetivoMock(...args),
  lerLimitesDoUsuario: () => lerLimitesMock(),
}));

import { getLimitesFichaFlatValues, LIM_POR_FICHA } from "../ficha_gates";
import { DUI_RRT_NORMATIVO, LIMITE_NORMATIVO_DEFAULTS, LIMITE_PARAMETROS, SEM_TETO_PA_C } from "../schema";
import { calcular } from "@/lib/domain/ficha_catalogo/_helpers";
import { FE19_DUI } from "@/lib/domain/ficha_catalogo/FE19_dui";

beforeEach(() => {
  getLimiteEfetivoMock.mockReset();
  lerLimitesMock.mockClear();
});

describe("leitura das linhas de limite", () => {
  it("FE20 (10 tipos): as linhas saem do banco uma vez só e vão a todos os tipos", async () => {
    getLimiteEfetivoMock.mockResolvedValue({});
    await getLimitesFichaFlatValues("FE20", "obra-1");
    expect(lerLimitesMock).toHaveBeenCalledTimes(1);
    expect(getLimiteEfetivoMock).toHaveBeenCalledTimes(10);
  });
});

const TOL_FT_VALORES = { tol_1: 6, tol_3_4: 6, tol_1_2: 6, tol_3_8: 6, tol_1_4: 6, tol_4: 4, tol_8: 4, tol_16: 4, tol_30: 4, tol_50: 3, tol_100: 2, tol_200: 1 };
const TOL_FT_ESPERADO = Object.fromEntries(Object.entries(TOL_FT_VALORES).map(([k, v]) => [`lim_gr_ft_${k}`, v]));

const FE20_VALORES: Record<string, Record<string, number>> = {
  volumetria_vv: { rolamento_min: 3, rolamento_max: 5, binder_min: 4, binder_max: 6 },
  volumetria_rbv: { min: 65, max: 75 },
  volumetria_vam: {
    tnm_9_5_vv3: 16, tnm_9_5_vv4: 15, tnm_9_5_vv5: 14,
    tnm_12_5_vv3: 15, tnm_12_5_vv4: 14, tnm_12_5_vv5: 13,
    tnm_19_vv3: 14, tnm_19_vv4: 13, tnm_19_vv5: 12,
    tnm_25_vv3: 13, tnm_25_vv4: 12, tnm_25_vv5: 11,
  },
  tolerancia_teor_contrato: { tolerancia_pct: 0.3 },
  grau_compactacao: { gc_min_percent: 92, gc_max_percent: 100 },
  rt_minima: { rt_min_mpa: 0.65 },
  filer_betume: { filer_min: 0.7, filer_max: 1.5 },
  marshall_cp: {
    absorcao_max_pct: 1.8, espessura_min_mm: 62, espessura_max_mm: 65,
    estab_min_kn: 8, fluxo_min_mm: 2.5, fluxo_max_mm: 3.5,
  },
  tolerancia_densidade: { gmm_replicas_max: 0.015, gmb_grupo_max: 0.01, calibracao_densimetro_max: 0.03 },
  faixa_trabalho: TOL_FT_VALORES,
};

const FE20_ESPERADO = {
  lim_vol_vv_rolamento_min: 3, lim_vol_vv_rolamento_max: 5,
  lim_vol_vv_binder_min: 4, lim_vol_vv_binder_max: 6,
  lim_vol_pbf_min: 65, lim_vol_pbf_max: 75,
  lim_vol_vam_tnm_9_5_vv3: 16, lim_vol_vam_tnm_9_5_vv4: 15, lim_vol_vam_tnm_9_5_vv5: 14,
  lim_vol_vam_tnm_12_5_vv3: 15, lim_vol_vam_tnm_12_5_vv4: 14, lim_vol_vam_tnm_12_5_vv5: 13,
  lim_vol_vam_tnm_19_vv3: 14, lim_vol_vam_tnm_19_vv4: 13, lim_vol_vam_tnm_19_vv5: 12,
  lim_vol_vam_tnm_25_vv3: 13, lim_vol_vam_tnm_25_vv4: 12, lim_vol_vam_tnm_25_vv5: 11,
  lim_tl_tolerancia_pct: 0.3,
  lim_vol_gc_min: 92, lim_vol_gc_max: 100,
  lim_rt_min_mpa: 0.65,
  lim_filer_betume_min: 0.7, lim_filer_betume_max: 1.5,
  lim_ms_absorcao_max_pct: 1.8, lim_ms_espessura_min_mm: 62, lim_ms_espessura_max_mm: 65,
  lim_ms_estab_min_kn: 8, lim_ms_fluxo_min_mm: 2.5, lim_ms_fluxo_max_mm: 3.5,
  lim_gmb_grupo_max: 0.01,
  ...TOL_FT_ESPERADO,
};

const FE02_VALORES = {
  aterro_corpo_isc_min: 2, aterro_corpo_exp_max: 4,
  aterro_camada_final_isc_min: 3, aterro_camada_final_exp_max: 2,
  reforco_isc_min: 20, reforco_exp_max: 1,
  sub_base_isc_min: 25, sub_base_exp_max: 1,
  base_isc_min: 80, base_exp_max: 0.5,
};

const FE02_ESPERADO = {
  lim_isc_aterro_corpo_min: 2, lim_exp_aterro_corpo_max: 4,
  lim_isc_aterro_camada_final_min: 3, lim_exp_aterro_camada_final_max: 2,
  lim_isc_reforco_min: 20, lim_exp_reforco_max: 1,
  lim_isc_sub_base_min: 25, lim_exp_sub_base_max: 1,
  lim_isc_base_min: 80, lim_exp_base_max: 0.5,
};

function mockDistintos() {
  getLimiteEfetivoMock.mockImplementation(async (_obra: string | null, tipo: string) => {
    if (tipo in FE20_VALORES) return FE20_VALORES[tipo];
    if (tipo === "isc_expansao") return FE02_VALORES;
    if (tipo === "dui_rrt") return { rrt_min_percent: 80 };
    if (tipo === "meta_gc") return { min_percent: 98 };
    if (tipo === "tolerancia_espessura") return { tol_percent: 4, janela_m: 100 };
    if (tipo === "vv_campo") return { vv_min_pct: 3, vv_max_pct: 8 };
    throw new Error(`tipo inesperado: ${tipo}`);
  });
}

function mockDefaults() {
  getLimiteEfetivoMock.mockImplementation(async (_obra: string | null, tipo: keyof typeof LIMITE_NORMATIVO_DEFAULTS) =>
    LIMITE_NORMATIVO_DEFAULTS[tipo]);
}

describe("T-227 S3d — valor não numérico gravado cai no default da norma", () => {
  it("pa_min_c null na linha gravada → lim_cap5070_pa_min_c = 46 (norma), nunca null", async () => {
    getLimiteEfetivoMock.mockImplementation(async (_o: string | null, tipo: keyof typeof LIMITE_NORMATIVO_DEFAULTS) =>
      tipo === "cap_50_70" ? { ...LIMITE_NORMATIVO_DEFAULTS.cap_50_70, pa_min_c: null } : LIMITE_NORMATIVO_DEFAULTS[tipo]);
    const r = await getLimitesFichaFlatValues("FE17", null);
    expect(r.lim_cap5070_pa_min_c).toBe(46);
    expect(r.lim_cap5070_pa_max_c).toBe(SEM_TETO_PA_C);
  });
});

describe("getLimitesFichaFlatValues (T-182 / T-227 S1.2)", () => {
  it("equivalência: valores distintos por campo, mesmas chaves dos 4 leitores antigos", async () => {
    mockDistintos();
    expect(await getLimitesFichaFlatValues("FE20", "obra-1")).toEqual(FE20_ESPERADO);
    expect(await getLimitesFichaFlatValues("FE19", null)).toEqual({ lim_dui_rrt_min: 80 });
    expect(await getLimitesFichaFlatValues("FE02", "obra-1")).toEqual(FE02_ESPERADO);
    // S3a.8: FE22/FE33 também leem o teto de GC e a absorção (reuso de FE20); FE33 + calibração
    const campo = { lim_meta_gc_min: 98, lim_tol_espessura_pct: 4, lim_vol_gc_max: 100, lim_ms_absorcao_max_pct: 1.8 };
    // T-252: Vv de campo só na FE22
    expect(await getLimitesFichaFlatValues("FE22", null)).toEqual({ ...campo, lim_vvcampo_min_pct: 3, lim_vvcampo_max_pct: 8 });
    expect(await getLimitesFichaFlatValues("FE33", null)).toEqual({ ...campo, lim_calib_densimetro_max_gcm3: 0.03 });
    expect(Object.keys(await getLimitesFichaFlatValues("FE20", null))).toHaveLength(43);
  });

  it("equivalência: defaults normativos", async () => {
    mockDefaults();
    const d = LIMITE_NORMATIVO_DEFAULTS;
    expect(await getLimitesFichaFlatValues("FE19", null)).toEqual({ lim_dui_rrt_min: d.dui_rrt.rrt_min_percent });
    expect(await getLimitesFichaFlatValues("FE22", null)).toEqual({
      lim_meta_gc_min: d.meta_gc.min_percent,
      lim_tol_espessura_pct: d.tolerancia_espessura.tol_percent,
      lim_vol_gc_max: 100,
      lim_ms_absorcao_max_pct: 2,
      lim_vvcampo_min_pct: d.vv_campo.vv_min_pct,
      lim_vvcampo_max_pct: d.vv_campo.vv_max_pct,
    });
    expect((await getLimitesFichaFlatValues("FE33", null)).lim_calib_densimetro_max_gcm3).toBe(0.04);
    const fe20 = await getLimitesFichaFlatValues("FE20", null);
    expect(fe20.lim_vol_vv_rolamento_min).toBe(d.volumetria_vv.rolamento_min);
    expect(fe20.lim_rt_min_mpa).toBe(d.rt_minima.rt_min_mpa);
    expect(fe20.lim_vol_gc_max).toBe(d.grau_compactacao.gc_max_percent);
    expect(fe20.lim_filer_betume_min).toBe(d.filer_betume.filer_min);
    expect(fe20.lim_ms_estab_min_kn).toBe(d.marshall_cp.estab_min_kn);
    expect(fe20.lim_gmb_grupo_max).toBe(d.tolerancia_densidade.gmb_grupo_max);
    expect(fe20.lim_gr_ft_tol_4).toBe(d.faixa_trabalho.tol_4);
    expect(fe20.lim_gr_ft_tol_200).toBe(d.faixa_trabalho.tol_200);
    const fe02 = await getLimitesFichaFlatValues("FE02", null);
    expect(fe02.lim_isc_base_min).toBe(d.isc_expansao.base_isc_min);
    expect(Object.keys(fe02)).toHaveLength(10);
  });

  it("fe_code aceita espaços e minúsculas", async () => {
    mockDistintos();
    expect(await getLimitesFichaFlatValues(" fe20 ", "obra-1")).toEqual(FE20_ESPERADO);
    expect(await getLimitesFichaFlatValues("fe33", null)).toMatchObject({ lim_meta_gc_min: 98, lim_tol_espessura_pct: 4 });
  });

  it("ficha sem limite → objeto vazio e nenhuma consulta", async () => {
    for (const fe of ["FE99"]) {
      expect(await getLimitesFichaFlatValues(fe, null)).toEqual({});
    }
    expect(getLimiteEfetivoMock).not.toHaveBeenCalled();
  });

  it("S3d.1: FE14/FE15/FE17 leem os lim_* do seu ligante (mesmos nomes do DECISÃO-60)", async () => {
    mockDefaults();
    const d = LIMITE_NORMATIVO_DEFAULTS;
    const fe17 = await getLimitesFichaFlatValues("FE17", null);
    expect(Object.keys(fe17)).toHaveLength(16);
    expect(fe17.lim_cap5070_pa_max_c).toBe(SEM_TETO_PA_C); // sempre emitido (DECISÃO-63)
    expect(fe17.lim_cap5070_visc_135_min_cp).toBe(d.cap_50_70.visc_135_min_cp);
    expect(fe17.lim_cap5070_ist_min).toBe(-1.5);
    const fe15 = await getLimitesFichaFlatValues("FE15", null);
    expect(Object.keys(fe15)).toHaveLength(14);
    expect(fe15.lim_cap6085_separacao_fase_max_c).toBe(5);
    const fe14 = await getLimitesFichaFlatValues("FE14", null);
    expect(Object.keys(fe14)).toHaveLength(16);
    expect(fe14.lim_ab_visc_175_min_cp_ab22).toBe(2200);
    expect(fe14.lim_ab_separacao_fase_max_c).toBe(9);
    expect(Object.keys(fe14).every((k) => k.startsWith("lim_ab_"))).toBe(true);
  });

  it("propaga obraId e consulta só os tipos necessários, uma vez cada", async () => {
    getLimiteEfetivoMock.mockResolvedValue({});
    await getLimitesFichaFlatValues("FE20", "obra-xyz");
    expect(getLimiteEfetivoMock).toHaveBeenCalledTimes(10); // S3a.7: + faixa_trabalho
    for (const call of getLimiteEfetivoMock.mock.calls) expect(call[0]).toBe("obra-xyz");
    getLimiteEfetivoMock.mockClear();
    await getLimitesFichaFlatValues("FE02", "obra-1");
    expect(getLimiteEfetivoMock).toHaveBeenCalledTimes(1);
    expect(getLimiteEfetivoMock).toHaveBeenCalledWith("obra-1", "isc_expansao", []); // 3º argumento: as linhas lidas uma vez só
    getLimiteEfetivoMock.mockClear();
    await getLimitesFichaFlatValues("FE33", null);
    expect(getLimiteEfetivoMock).toHaveBeenCalledTimes(5); // S3a.8: + grau_compactacao, marshall_cp, tolerancia_densidade
  });

  it("LIM_POR_FICHA cobre todo lim_* de LIMITE_PARAMETROS, sem lim desconhecido", () => {
    const todos = new Set(Object.values(LIM_POR_FICHA).flat());
    const conhecidos = LIMITE_PARAMETROS.map((p) => p.lim)
      .filter((l): l is string => l !== null);
    expect([...todos].sort()).toEqual([...new Set(conhecidos)].sort());
  });

  it("FE19 sem limite configurado → default normativo 70 → RRT 72 aprova (cadeia completa)", async () => {
    getLimiteEfetivoMock.mockImplementationOnce(async (_obra: string | null, tipo: string) => {
      expect(tipo).toBe("dui_rrt");
      return DUI_RRT_NORMATIVO as never;
    });
    const limites = await getLimitesFichaFlatValues("FE19", null);
    expect(limites).toEqual({ lim_dui_rrt_min: 70 });

    const r = calcular(FE19_DUI, {
      estabilidade_seca_1: 12,
      estabilidade_seca_2: 12,
      estabilidade_seca_3: 12,
      estabilidade_condicionada_1: 8.64,
      estabilidade_condicionada_2: 8.64,
      estabilidade_condicionada_3: 8.64,
      ...limites,
    });
    expect(r.dui_pct).toBeCloseTo(72, 6);
    expect(r.dui_status).toBe(1);
  });
});

describe("T-227 S3b.2 — FE04 no leitor genérico", () => {
  it("devolve os 15 lim_* (5 camadas x GC mín., umidade abaixo e acima)", async () => {
    getLimiteEfetivoMock.mockImplementation(async (_o: string | null, tipo: string) => {
      const camadas = ["corpo_aterro", "camada_final", "subleito_reforco", "sub_base", "base"];
      const campos = tipo === "gc_solo" ? ["min_pct"] : ["abaixo_pp", "acima_pp"];
      return Object.fromEntries(camadas.flatMap((c) => campos.map((f) => [`${c}_${f}`, 7]))) as never;
    });
    const r = await getLimitesFichaFlatValues("FE04", null);
    expect(Object.keys(r)).toHaveLength(15);
    expect(r.lim_gc_solo_base_min_pct).toBe(7);
    expect(r.lim_umid_comp_sub_base_abaixo_pp).toBe(7);
    expect(r.lim_umid_comp_corpo_aterro_acima_pp).toBe(7);
  });
});

describe("T-227 S3a.1 — FE18, FE21, FE24 e FE34 no leitor genérico", () => {
  const TEMP = { tol_c: 4, compactacao_min_c: 150 };
  const FT = { aplicacao_tol_c: 5, ambiente_min_c: 11, trafego_max_c: 46, ambiente_min_fino_c: 16, espessura_fina_cm: 3.5 };
  function mockAsfalto() {
    getLimiteEfetivoMock.mockImplementation(async (_o: string | null, tipo: string) => {
      if (tipo === "temperatura_mistura") return TEMP;
      if (tipo === "faixa_temperatura") return FT;
      if (tipo === "umidade_mistura") return { max_pct: 0.25 };
      if (tipo === "tolerancia_densidade") return { gmm_replicas_max: 0.015, gmb_grupo_max: 0.02 };
      if (tipo === "iri") return { novo_max_m_km: 1.8, restauracao_max_m_km: 2.3 };
      throw new Error(`tipo inesperado: ${tipo}`);
    });
  }

  it("FE18 lê tolerância, piso de compactação e umidade", async () => {
    mockAsfalto();
    expect(await getLimitesFichaFlatValues("FE18", "obra-1")).toEqual({
      lim_temp_mistura_tol_c: 4,
      lim_temp_mistura_min_c: 150,
      lim_umid_mistura_max_pct: 0.25,
      // S5.1: campo novo ausente no mock → cai na norma
      lim_umid_mistura_max_pct_basaltico: LIMITE_NORMATIVO_DEFAULTS.umidade_mistura.max_pct_basaltico,
      // ausente no mock → cai na norma (nunca undefined)
      lim_temp_mistura_teto_sem_alvo_c: LIMITE_NORMATIVO_DEFAULTS.temperatura_mistura.teto_sem_alvo_c,
    });
  });

  it("FE21 lê tolerância, piso e os 3 números da superfície da pista", async () => {
    mockAsfalto();
    expect(await getLimitesFichaFlatValues("FE21", null)).toEqual({
      lim_temp_mistura_tol_c: 4,
      lim_temp_mistura_min_c: 150,
      lim_temp_superficie_min_c: 11,
      lim_temp_superficie_min_fino_c: 16,
      lim_temp_superficie_espessura_fina_cm: 3.5,
    });
  });

  it("FE24 lê o IRI por tipo de obra; FE34 lê o desvio das réplicas do Gmm", async () => {
    mockAsfalto();
    expect(await getLimitesFichaFlatValues("FE24", null)).toEqual({
      lim_iri_novo_max_m_km: 1.8,
      lim_iri_restauracao_max_m_km: 2.3,
    });
    expect(await getLimitesFichaFlatValues("FE34", null)).toEqual({ lim_gmm_replicas_max: 0.015 });
  });

  // DECISÃO-53 c (adaptado de propósito): o `?? default` saiu do leitor; o preenchimento em camadas
  // (norma ← tenant ← obra) vive em getLimiteEfetivo e é testado em queries.test.ts.
  it("o leitor repassa o valor completo que getLimiteEfetivo devolve (sem default próprio)", async () => {
    getLimiteEfetivoMock.mockImplementation(async (_o: string | null, tipo: string) =>
      tipo === "faixa_temperatura"
        ? { ...LIMITE_NORMATIVO_DEFAULTS.faixa_temperatura, ambiente_min_c: 12, ambiente_min_fino_c: 18 }
        : LIMITE_NORMATIVO_DEFAULTS[tipo as keyof typeof LIMITE_NORMATIVO_DEFAULTS]);
    const v = await getLimitesFichaFlatValues("FE21", null);
    expect(v.lim_temp_superficie_min_c).toBe(12);
    expect(v.lim_temp_superficie_min_fino_c).toBe(18);
    expect(v.lim_temp_superficie_espessura_fina_cm).toBe(3);
  });

  it("FE20 ganha os 9 lim_* da 0122 (fíler, Marshall do CP, Gmb do grupo); FE22 não muda", () => {
    expect(LIM_POR_FICHA.FE20).toHaveLength(43);
    expect(LIM_POR_FICHA.FE20).toEqual(expect.arrayContaining([
      "lim_filer_betume_min", "lim_filer_betume_max", "lim_ms_absorcao_max_pct",
      "lim_ms_espessura_min_mm", "lim_ms_espessura_max_mm", "lim_ms_estab_min_kn",
      "lim_ms_fluxo_min_mm", "lim_ms_fluxo_max_mm", "lim_gmb_grupo_max",
    ]));
    // S3a.8: FE22 ganha teto de GC e absorção; FE33 ganha ainda a calibração
    // T-252: FE22 ganha o Vv de campo; FE33 não
    expect(LIM_POR_FICHA.FE22).toEqual(["lim_meta_gc_min", "lim_tol_espessura_pct", "lim_vvcampo_min_pct", "lim_vvcampo_max_pct", "lim_vol_gc_max", "lim_ms_absorcao_max_pct"]);
    expect(LIM_POR_FICHA.FE33).toEqual(["lim_meta_gc_min", "lim_tol_espessura_pct", "lim_vol_gc_max", "lim_ms_absorcao_max_pct", "lim_calib_densimetro_max_gcm3"]);
  });
});
