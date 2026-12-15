/**
 * FE12 — Índice de forma com paquímetro (T-232, DNIT 425/2020-ME). Limite ≤ 2,0 da DNIT 031/2024-ES.
 */
import { describe, it, expect } from "vitest";
import { FE12_INDICE_FORMA, FE12_FRACOES } from "./FE12_indice_forma";
import { calcular, buildZodSchema, getSpec, camposObrigatoriosVazios } from "./_helpers";
import { FICHA_CATALOG } from "./index";

const spec = FE12_INDICE_FORMA;
const grao = (c: number, e: number) => ({ c_mm: c, e_mm: e });
const grãos = (n: number, c: number, e: number) => Array.from({ length: n }, () => grao(c, e));
const lims = { lim_forma_max: 2 };

describe("FE12 — estrutura", () => {
  it("registrada no catálogo, família solos_agregados, norma DNIT 425/2020-ME", () => {
    expect(FICHA_CATALOG.FE12).toBe(spec);
    expect(getSpec("FE12")).toBe(spec);
    expect(spec.familia).toBe("solos_agregados");
    expect(spec.norma_principal).toMatch(/DNIT 425\/2020-ME/);
  });

  it("8 frações da norma: 75, 63, 50, 37,5, 25, 19, 12,5 e 9,5 mm", () => {
    expect(FE12_FRACOES.map((f) => f.mm)).toEqual([75, 63, 50, 37.5, 25, 19, 12.5, 9.5]);
  });

  it("outputs únicos, schema zod válido, 1 campo de linhas por fração", () => {
    const outs = spec.formulas.map((f) => f.output);
    expect(new Set(outs).size).toBe(outs.length);
    expect(() => buildZodSchema(spec)).not.toThrow();
    expect(spec.resultado_bruto.filter((c) => c.tipo === "table_log_rows")).toHaveLength(8);
  });
});

describe("FE12 — número de partículas por fração (eq. 1: Ni = 200 ÷ ΣFi × Fi)", () => {
  it("60 % em 19 mm e 40 % em 12,5 mm → 120 e 80 grãos", () => {
    const r = calcular(spec, { ret_pct_19: 60, ret_pct_12_5: 40, ...lims });
    expect(r.soma_fi_pct).toBe(100);
    expect(r.ni_19).toBe(120);
    expect(r.ni_12_5).toBe(80);
  });

  it("normaliza pela soma: 30 % e 20 % (soma 50) → 120 e 80", () => {
    const r = calcular(spec, { ret_pct_19: 30, ret_pct_12_5: 20 });
    expect(r.ni_19).toBe(120);
    expect(r.ni_12_5).toBe(80);
  });

  it("fração com menos de 5 % retido é desprezada (Ni 0) e não entra na soma", () => {
    const r = calcular(spec, { ret_pct_19: 60, ret_pct_12_5: 37, ret_pct_9_5: 3 });
    expect(r.ni_9_5).toBe(0);
    expect(r.soma_fi_pct).toBe(97);
    expect(r.ni_19).toBe(124); // 200/97*60 = 123,7 → 124
  });

  it("arredonda ao inteiro mais próximo; fração sem % informado fica nula", () => {
    const r = calcular(spec, { ret_pct_19: 100 });
    expect(r.ni_19).toBe(200);
    expect(r.ni_25).toBeNull();
  });
});

describe("FE12 — conferência de contagem por fração", () => {
  it("medidos = Ni → ok; faltando grão → não ok; fração desprezada não conta", () => {
    const ok = calcular(spec, { ret_pct_19: 60, ret_pct_12_5: 40, graos_19: grãos(120, 20, 10), graos_12_5: grãos(80, 15, 10) });
    expect(ok.n_med_19).toBe(120);
    expect(ok.contagem_ok_19).toBe(1);
    expect(ok.contagem_ok_12_5).toBe(1);
    expect(ok.contagem_ok).toBe(1);
    const falta = calcular(spec, { ret_pct_19: 60, ret_pct_12_5: 40, graos_19: grãos(119, 20, 10), graos_12_5: grãos(80, 15, 10) });
    expect(falta.contagem_ok_19).toBe(0);
    expect(falta.contagem_ok).toBe(0);
  });
});

describe("FE12 — índice de forma (eq. 2: I = c_médio ÷ e_médio)", () => {
  const base = { ret_pct_19: 60, ret_pct_12_5: 40, graos_19: grãos(120, 20, 10), graos_12_5: grãos(80, 15, 10) };

  it("c_médio 18 mm, e_médio 10 mm → I = 1,8 e passa no limite 2,0", () => {
    const r = calcular(spec, { ...base, ...lims });
    expect(r.graos_total_n).toBe(200);
    expect(r.c_medio_mm).toBe(18);
    expect(r.e_medio_mm).toBe(10);
    expect(r.indice_forma).toBe(1.8);
    expect(r.indice_forma_status).toBe(1);
  });

  it("expresso ao décimo mais próximo", () => {
    const r = calcular(spec, { ret_pct_19: 100, graos_19: [grao(19, 10), grao(20, 10), grao(21, 10)], ...lims });
    expect(r.indice_forma).toBe(2); // 20/10 = 2,0
    const r2 = calcular(spec, { ret_pct_19: 100, graos_19: [grao(17, 10), grao(18, 10), grao(18, 10)], ...lims });
    expect(r2.indice_forma).toBe(1.8); // (53/3)/10 = 1,7667 → 1,8
  });

  it("acima do limite reprova; no limite passa; sem limite configurado não há status", () => {
    const alto = calcular(spec, { ret_pct_19: 100, graos_19: grãos(200, 25, 10), ...lims });
    expect(alto.indice_forma).toBe(2.5);
    expect(alto.indice_forma_status).toBe(0);
    const limite = calcular(spec, { ret_pct_19: 100, graos_19: grãos(200, 20, 10), ...lims });
    expect(limite.indice_forma_status).toBe(1);
    const sem = calcular(spec, { ret_pct_19: 100, graos_19: grãos(200, 20, 10) });
    expect(sem.indice_forma_status).toBeNull();
  });

  it("sem medidas: tudo nulo, nunca zero; espessura zero não vira infinito", () => {
    const r = calcular(spec, { ...lims });
    expect(r.indice_forma).toBeNull();
    expect(r.c_medio_mm).toBeNull();
    const z = calcular(spec, { ret_pct_19: 100, graos_19: [grao(20, 0)], ...lims });
    expect(z.indice_forma).toBeNull();
  });

  it("razão c/e por grão calculada na linha", () => {
    const col = spec.resultado_bruto.find((c) => c.name === "graos_19")!.logRowsConfig!.colunas.find((x) => x.name === "razao_ce");
    expect(col?.formula_expr).toBe("c_mm / e_mm");
  });
});

describe("FE12 — validar exige ao menos uma fração completa", () => {
  const spec = FICHA_CATALOG.FE12;
  const faltando = (bruto: Record<string, unknown>) => camposObrigatoriosVazios(spec, bruto);
  const graosOk = [{ c_mm: 20, e_mm: 10 }];

  it("ficha vazia não valida, com mensagem em português", () => {
    const r = faltando({});
    expect(r).toHaveLength(1);
    expect(r[0].label).toBe("Ao menos uma fração completa (% retido e medidas dos grãos)");
  });

  it("só % retido, sem grãos, não valida", () => {
    expect(faltando({ ret_pct_75: 40 })).toHaveLength(1);
    expect(faltando({ ret_pct_75: 40, graos_75: [] })).toHaveLength(1);
  });

  it("só grãos, sem % retido, não valida", () => {
    expect(faltando({ graos_75: graosOk })).toHaveLength(1);
  });

  it("grão sem comprimento ou sem espessura não conta como medido", () => {
    expect(faltando({ ret_pct_75: 40, graos_75: [{ c_mm: 20 }] })).toHaveLength(1);
    expect(faltando({ ret_pct_75: 40, graos_75: [{ e_mm: 10 }] })).toHaveLength(1);
  });

  it("retido de uma fração e grãos de OUTRA fração não valida (tem de ser a mesma)", () => {
    expect(faltando({ ret_pct_75: 40, graos_63: graosOk })).toHaveLength(1);
  });

  it("uma fração completa valida (% retido zero também é informado)", () => {
    expect(faltando({ ret_pct_75: 40, graos_75: graosOk })).toEqual([]);
    expect(faltando({ ret_pct_37_5: 0, graos_37_5: graosOk })).toEqual([]);
  });

  it("duas frações, uma completa e outra só com retido, valida (regra é pelo menos uma)", () => {
    expect(faltando({ ret_pct_75: 40, graos_75: graosOk, ret_pct_63: 30 })).toEqual([]);
  });

  it("o rascunho continua salvando vazio", () => {
    expect(buildZodSchema(spec).partial().safeParse({}).success).toBe(true);
  });
});
