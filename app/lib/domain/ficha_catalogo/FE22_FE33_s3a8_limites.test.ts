/**
 * T-227 S3a.8 — teto de GC, absorção do CP e (FE33) desvio-padrão da calibração
 * passam a ler `lim_*` (DECISÃO-56 a). Nos defaults de norma o resultado é o de antes.
 */
import { describe, it, expect } from "vitest";
import { FE22_SONDA_ROTATIVA } from "./FE22_sonda_rotativa";
import { FE33_DENSIMETRO_NN } from "./FE33_densimetro_nn";
import { calcular } from "./_helpers";

const LIMS = { lim_meta_gc_min: 97, lim_vol_gc_max: 100, lim_ms_absorcao_max_pct: 2 };

// GC = 2,45 / 2,5 = 98 %
const FE22_CTX = {
  metodo_gc: "CILINDRO",
  massa_cilindro_vazio: 2500,
  massa_cilindro_cheio: 4950,
  volume_cilindro: 1000,
  umidade_material_pct: 0,
  densidade_maxima_teorica_gmm: 2.5,
  gmb_projeto: 2.5,
};
// absorção = (1210 - 1200) / (1210 - 700) = 1,96 %
const CP = { cp_massa_ar: 1200, cp_massa_imersa: 700, cp_massa_ssd: 1210 };
const FE33_CTX = {
  metodo_gc: "CP_EXTRAIDO",
  ...CP,
  densidade_maxima_teorica_gmm: 2.45,
  gmb_projeto: 2.4, // GC = 2,3529 / 2,4 = 98,0 %
  desvio_padrao_calibracao_gcm3: 0.03,
};

describe("S3a.8 — FE22", () => {
  it("equivalência nos defaults: GC 98 % aprovado, absorção 1,96 % aprovada", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, { ...FE22_CTX, ...LIMS });
    expect(r.gc_status).toBe(1);
    const c = calcular(FE22_SONDA_ROTATIVA, { ...FE22_CTX, ...CP, metodo_gc: "CP_EXTRAIDO", ...LIMS });
    expect(c.cp_absorcao_status).toBe(1);
  });
  it("teto: lim_vol_gc_max 97,5 reprova GC 98 %; sem o lim sai null", () => {
    expect(calcular(FE22_SONDA_ROTATIVA, { ...FE22_CTX, ...LIMS, lim_vol_gc_max: 97.5 }).gc_status).toBe(0);
    const { lim_vol_gc_max: _o, ...sem } = LIMS;
    expect(calcular(FE22_SONDA_ROTATIVA, { ...FE22_CTX, ...sem }).gc_status).toBeNull();
  });
  it("absorção: lim 1,5 reprova 1,96 %; sem o lim sai null", () => {
    const base = { ...FE22_CTX, ...CP, metodo_gc: "CP_EXTRAIDO", ...LIMS };
    expect(calcular(FE22_SONDA_ROTATIVA, { ...base, lim_ms_absorcao_max_pct: 1.5 }).cp_absorcao_status).toBe(0);
    expect(calcular(FE22_SONDA_ROTATIVA, { ...base, lim_ms_absorcao_max_pct: null }).cp_absorcao_status).toBeNull();
  });
});

describe("S3a.8 — FE33", () => {
  const ctx = { ...FE33_CTX, ...LIMS, lim_calib_densimetro_max_gcm3: 0.04 };
  it("equivalência nos defaults", () => {
    const r = calcular(FE33_DENSIMETRO_NN, ctx);
    expect(r.gc_status).toBe(1);
    expect(r.cp_absorcao_status).toBe(1);
    expect(r.calibracao_status).toBe(1);
  });
  it("calibração: limite 0,02 reprova 0,03; 0,04 exato aprova; sem lim sai null", () => {
    expect(calcular(FE33_DENSIMETRO_NN, { ...ctx, lim_calib_densimetro_max_gcm3: 0.02 }).calibracao_status).toBe(0);
    expect(calcular(FE33_DENSIMETRO_NN, { ...ctx, desvio_padrao_calibracao_gcm3: 0.04 }).calibracao_status).toBe(1);
    expect(calcular(FE33_DENSIMETRO_NN, { ...ctx, lim_calib_densimetro_max_gcm3: null }).calibracao_status).toBeNull();
  });
  it("teto de GC e absorção configuráveis", () => {
    expect(calcular(FE33_DENSIMETRO_NN, { ...ctx, lim_vol_gc_max: 97.5 }).gc_status).toBe(0);
    expect(calcular(FE33_DENSIMETRO_NN, { ...ctx, lim_ms_absorcao_max_pct: 1.5 }).cp_absorcao_status).toBe(0);
  });
});
