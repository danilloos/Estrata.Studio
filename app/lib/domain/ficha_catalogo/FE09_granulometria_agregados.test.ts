/**
 * FE09 — Análise granulométrica de agregados (T-232, RF017, DNER-ME 083/98).
 * Números do exemplo numérico: amostra seca 2570,0 g, brita 3/4".
 */
import { describe, it, expect } from "vitest";
import { FE09_GRANULOMETRIA_AGREGADOS, FE09_PENEIRAS, pontosGranulometria } from "./FE09_granulometria_agregados";
import { calcular, buildZodSchema, getSpec } from "./_helpers";
import { FICHA_CATALOG } from "./index";

const spec = FE09_GRANULOMETRIA_AGREGADOS;
const RETIDO_EXEMPLO: Record<string, number> = {
  "3": 0, "2": 0, "1": 0, "3_4": 89.2, "1_2": 2251.1, "3_8": 2507.3, "4": 2544.3, "8": 2546, "30": 2547, "50": 2549.9, "100": 2554, "200": 2560,
};
const tabela = (retido: Record<string, number>, fx_min: Record<string, number> = {}, fx_max: Record<string, number> = {}) => ({
  pn_tabela: { values: { retido_g: retido, fx_min, fx_max } },
});

describe("FE09 — estrutura", () => {
  it("registrada no catálogo, família solos_agregados", () => {
    expect(FICHA_CATALOG.FE09).toBe(spec);
    expect(getSpec("FE09")).toBe(spec);
    expect(spec.fe_code).toBe("FE09");
    expect(spec.familia).toBe("solos_agregados");
    expect(spec.norma_principal).toMatch(/DNER-ME 083\/98/);
  });

  it("série fixa de 17 peneiras do 3\" ao nº 200, com abertura em mm", () => {
    expect(FE09_PENEIRAS).toHaveLength(17);
    expect(FE09_PENEIRAS[0]).toMatchObject({ row: "3", mm: 76.2 });
    expect(FE09_PENEIRAS.at(-1)).toMatchObject({ row: "200", mm: 0.075 });
  });

  it("outputs únicos e schema zod válido", () => {
    const outs = spec.formulas.map((f) => f.output);
    expect(new Set(outs).size).toBe(outs.length);
    expect(() => buildZodSchema(spec)).not.toThrow();
  });
});

describe("FE09 — umidade higroscópica e amostra seca", () => {
  it("umidade = água ÷ material seco × 100 (cápsula)", () => {
    const r = calcular(spec, { cap_g: 20, cap_umido_g: 120, cap_seco_g: 118 });
    expect(r.hig_agua_g).toBe(2);
    expect(r.hig_seco_g).toBe(98);
    expect(r.umidade_higroscopica_pct as number).toBeCloseTo((2 / 98) * 100, 6);
  });

  it("amostra seca = amostra total ÷ (1 + h/100); sem cápsula (agregado seco) h = 0", () => {
    const a = calcular(spec, { massa_amostra_g: 2570, cap_g: 20, cap_umido_g: 120, cap_seco_g: 118 });
    expect(a.amostra_total_seca_g as number).toBeCloseTo(2570 / (1 + 2 / 98), 4);
    const b = calcular(spec, { massa_amostra_g: 2570 });
    expect(b.amostra_total_seca_g).toBe(2570);
  });

  it("sem massa da amostra: tudo nulo, nunca zero", () => {
    const r = calcular(spec, {});
    expect(r.amostra_total_seca_g).toBeNull();
    expect(r.pn_pct_3_4).toBeNull();
  });
});

describe("FE09 — peneiramento (exemplo numérico)", () => {
  const r = calcular(spec, { massa_amostra_g: 2570, ...tabela(RETIDO_EXEMPLO) });

  it("passando (g) = amostra seca − retido acumulado", () => {
    expect(r.pn_pass_g_3_4 as number).toBeCloseTo(2480.8, 4);
    expect(r.pn_pass_g_1_2 as number).toBeCloseTo(318.9, 4);
    expect(r.pn_pass_g_200 as number).toBeCloseTo(10, 4);
  });

  it("% passando com 1 casa: 3/4\" 96,5 · 1/2\" 12,4 · 3/8\" 2,4 · nº4 1,0 · nº200 0,4", () => {
    expect(r.pn_pct_3_4).toBe(96.5);
    expect(r.pn_pct_1_2).toBe(12.4);
    expect(r.pn_pct_3_8).toBe(2.4);
    expect(r.pn_pct_4).toBe(1);
    expect(r.pn_pct_200).toBe(0.4);
    expect(r.pn_pct_3).toBe(100);
  });

  it("peneira sem leitura (nº10 em branco) fica nula, não zero", () => {
    expect(r.pn_pct_10).toBeNull();
    expect(r.pn_pass_g_10).toBeNull();
  });
});

describe("FE09 — resumo da granulometria", () => {
  const completo = { ...RETIDO_EXEMPLO, "10": 2546.5, "40": 2548 };
  const r = calcular(spec, { massa_amostra_g: 2570, ...tabela(completo) });

  it("frações: pedregulho > 4,8 mm, areia grossa, areia média, entre nº40 e nº200, passando nº200", () => {
    expect(r.res_pedregulho_pct as number).toBeCloseTo(100 - 1.0, 4);
    expect(r.res_areia_grossa_pct as number).toBeCloseTo(1.0 - (r.pn_pct_10 as number), 4);
    expect(r.res_areia_media_pct as number).toBeCloseTo((r.pn_pct_10 as number) - (r.pn_pct_40 as number), 4);
    expect(r.res_entre_40_200_pct as number).toBeCloseTo((r.pn_pct_40 as number) - 0.4, 4);
    expect(r.res_passando_200_pct).toBe(0.4);
  });

  it("as frações somam 100 %", () => {
    const soma =
      (r.res_pedregulho_pct as number) + (r.res_areia_grossa_pct as number) + (r.res_areia_media_pct as number) +
      (r.res_entre_40_200_pct as number) + (r.res_passando_200_pct as number);
    expect(soma).toBeCloseTo(100, 4);
  });

  it("sem nº10 ou nº40 o resumo que depende deles fica nulo", () => {
    const s = calcular(spec, { massa_amostra_g: 2570, ...tabela(RETIDO_EXEMPLO) });
    expect(s.res_areia_grossa_pct).toBeNull();
    expect(s.res_passando_200_pct).toBe(0.4);
  });
});

describe("FE09 — faixa de trabalho (status por peneira e da ficha)", () => {
  const fxMin = { "3_4": 90, "1_2": 5, "3_8": 0 };
  const fxMax = { "3_4": 100, "1_2": 15, "3_8": 5 };

  it("dentro da faixa: 1; fora: 0; sem faixa: nulo", () => {
    const r = calcular(spec, { massa_amostra_g: 2570, ...tabela(RETIDO_EXEMPLO, fxMin, fxMax) });
    expect(r.pn_st_3_4).toBe(1); // 96,5 em 90–100
    expect(r.pn_st_1_2).toBe(1); // 12,4 em 5–15
    expect(r.pn_st_3_8).toBe(1); // 2,4 em 0–5
    expect(r.pn_st_4).toBeNull(); // sem faixa na nº4
    expect(r.faixa_status).toBe(1);
  });

  it("qualquer peneira fora reprova a ficha", () => {
    const r = calcular(spec, { massa_amostra_g: 2570, ...tabela(RETIDO_EXEMPLO, fxMin, { ...fxMax, "1_2": 10 }) });
    expect(r.pn_st_1_2).toBe(0); // 12,4 > 10
    expect(r.faixa_status).toBe(0);
  });

  it("limites nos extremos passam (≥ mín e ≤ máx)", () => {
    const r = calcular(spec, { massa_amostra_g: 2570, ...tabela(RETIDO_EXEMPLO, { "1_2": 12.4 }, { "1_2": 12.4 }) });
    expect(r.pn_st_1_2).toBe(1);
  });

  it("sem nenhuma faixa preenchida, a ficha não tem status de faixa", () => {
    const r = calcular(spec, { massa_amostra_g: 2570, ...tabela(RETIDO_EXEMPLO) });
    expect(r.faixa_status).toBeNull();
  });
});

describe("FE09 — pontos do gráfico (pontosGranulometria)", () => {
  const calc = calcular(spec, { massa_amostra_g: 2570, ...tabela(RETIDO_EXEMPLO, { "3_4": 90, "1_2": 5 }, { "3_4": 100, "1_2": 15 }) });
  const bruto = tabela(RETIDO_EXEMPLO, { "3_4": 90, "1_2": 5 }, { "3_4": 100, "1_2": 15 });
  const pts = pontosGranulometria(calc, bruto);

  it("um ponto por peneira com leitura, na ordem da maior para a menor abertura", () => {
    expect(pts.map((p) => p.mm)).toEqual([76.2, 50.8, 25.4, 19.1, 12.7, 9.5, 4.8, 2.4, 0.6, 0.3, 0.15, 0.075]);
    expect(pts.find((p) => p.mm === 19.1)?.passante).toBe(96.5);
  });

  it("faixa de trabalho só onde foi preenchida", () => {
    const p = pts.find((x) => x.mm === 12.7)!;
    expect(p.min).toBe(5);
    expect(p.max).toBe(15);
    expect(pts.find((x) => x.mm === 9.5)).toMatchObject({ min: null, max: null });
  });

  it("peneira sem leitura (nº 10) não vira ponto; ficha vazia → lista vazia", () => {
    expect(pts.some((p) => p.mm === 2.0)).toBe(false);
    expect(pontosGranulometria({}, {})).toEqual([]);
  });
});
