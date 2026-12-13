/**
 * Testes da spec FE08 — Tração na Flexão de CPs Prismáticos (T-67).
 *
 * Valores numéricos verificados à mão contra a fórmula da ABNT NBR 12142
 * (ver comentário de cada teste).
 */
import { describe, it, expect } from "vitest";
import { FE08_TRACAO_FLEXAO } from "./FE08_tracao_flexao";
import { calcular, buildZodSchema } from "./_helpers";
import { FICHA_CATALOG } from "./index";

describe("FE08 — estrutura da spec", () => {
  it("fe_code = 'FE08', familia = 'concreto_portland'", () => {
    expect(FE08_TRACAO_FLEXAO.fe_code).toBe("FE08");
    expect(FE08_TRACAO_FLEXAO.familia).toBe("concreto_portland");
  });

  it("norma_principal = ABNT NBR 12142:2010", () => {
    expect(FE08_TRACAO_FLEXAO.norma_principal).toBe("ABNT NBR 12142:2010");
  });

  // ABNT NBR 5738:2015 Tabela 1: vão = 3 × aresta (100/150/250/450 mm) =
  // 300/450/750/1350 mm. Faixa antiga 250–700 dava alerta falso a 750.
  it("vao_livre_mm: faixa de alerta cobre 300–1350 mm (NBR 5738:2015 Tab. 1)", () => {
    const campo = FE08_TRACAO_FLEXAO.resultado_bruto.find((c) => c.name === "vao_livre_mm");
    const regra = campo?.validations?.[0]?.regra;
    expect(regra).toBeDefined();
    const ok = (value: number) => regra!({ value } as never);
    expect(ok(750)).toBe(true);
    expect(ok(450)).toBe(true);
    expect(ok(300)).toBe(true);
    expect(ok(1350)).toBe(true);
    expect(ok(200)).toBe(false);
    expect(ok(1400)).toBe(false);
  });

  it("tem 5 fórmulas com id/output/formula_expr/vars não-vazios", () => {
    expect(FE08_TRACAO_FLEXAO.formulas).toHaveLength(5);
    for (const f of FE08_TRACAO_FLEXAO.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("outputs de fórmula são únicos", () => {
    const outputs = FE08_TRACAO_FLEXAO.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("registrada em FICHA_CATALOG", () => {
    expect(FICHA_CATALOG.FE08).toBe(FE08_TRACAO_FLEXAO);
  });

  it("buildZodSchema não lança (schema válido)", () => {
    expect(() => buildZodSchema(FE08_TRACAO_FLEXAO)).not.toThrow();
  });
});

describe("FE08 — calcular() com valores nominais", () => {
  const nominal = {
    fctm_projeto_mpa: 2.0,
    abatimento_min_mm: 40,
    abatimento_max_mm: 80,
    abatimento_medido_mm: 55,
    vao_livre_mm: 450,
    tf_tabela: {
      values: {
        cp1: { carga_kgf: 1500, largura_mm: 150, altura_mm: 150 },
        cp2: { carga_kgf: 1800, largura_mm: 150, altura_mm: 150 },
      },
    },
  };

  // σ = (P × 9,80665 × L) / (b × h²)
  // cp1: (1500×9,80665×450)/(150×150²) = 6.619.488,75/3.375.000 ≈ 1,96 MPa
  it("tf_cp1_tensao_mpa ≈ 1,96", () => {
    const r = calcular(FE08_TRACAO_FLEXAO, nominal);
    expect(r.tf_cp1_tensao_mpa).toBeCloseTo(1.96, 2);
  });

  // cp2: (1800×9,80665×450)/(150×150²) ≈ 2,35 MPa
  it("tf_cp2_tensao_mpa ≈ 2,35", () => {
    const r = calcular(FE08_TRACAO_FLEXAO, nominal);
    expect(r.tf_cp2_tensao_mpa).toBeCloseTo(2.35, 2);
  });

  it("tf_tensao_adotada_mpa = MAX(cp1, cp2) = 2,35 (cp2 vence)", () => {
    const r = calcular(FE08_TRACAO_FLEXAO, nominal);
    expect(r.tf_tensao_adotada_mpa).toBeCloseTo(2.35, 2);
  });

  it("fctm_atendido = 1 quando tensão adotada ≥ fctm de projeto", () => {
    const r = calcular(FE08_TRACAO_FLEXAO, nominal);
    expect(r.fctm_atendido).toBe(1);
  });

  it("fctm_atendido = 0 quando tensão adotada < fctm de projeto", () => {
    const r = calcular(FE08_TRACAO_FLEXAO, { ...nominal, fctm_projeto_mpa: 5 });
    expect(r.fctm_atendido).toBe(0);
  });

  it("abatimento_conforme = 1 dentro da faixa do traço aprovado (política do cliente, concreto 03)", () => {
    const r = calcular(FE08_TRACAO_FLEXAO, nominal);
    expect(r.abatimento_conforme).toBe(1);
  });

  it("abatimento_conforme = 1 nos extremos da faixa (40 e 80 mm)", () => {
    expect(calcular(FE08_TRACAO_FLEXAO, { ...nominal, abatimento_medido_mm: 40 }).abatimento_conforme).toBe(1);
    expect(calcular(FE08_TRACAO_FLEXAO, { ...nominal, abatimento_medido_mm: 80 }).abatimento_conforme).toBe(1);
  });

  it("abatimento_conforme = 1 com 70 mm (antes reprovava pelo teto fixo de 60 mm)", () => {
    const r = calcular(FE08_TRACAO_FLEXAO, { ...nominal, abatimento_medido_mm: 70 });
    expect(r.abatimento_conforme).toBe(1);
  });

  it("abatimento_conforme = 0 acima do máximo ou abaixo do mínimo da faixa", () => {
    expect(calcular(FE08_TRACAO_FLEXAO, { ...nominal, abatimento_medido_mm: 81 }).abatimento_conforme).toBe(0);
    expect(calcular(FE08_TRACAO_FLEXAO, { ...nominal, abatimento_medido_mm: 39 }).abatimento_conforme).toBe(0);
  });

  it("abatimento_conforme = null sem os limites da faixa (nunca finge aprovação)", () => {
    const { abatimento_min_mm: _a, abatimento_max_mm: _b, ...semFaixa } = nominal;
    expect(calcular(FE08_TRACAO_FLEXAO, semFaixa).abatimento_conforme).toBeNull();
    expect(calcular(FE08_TRACAO_FLEXAO, { ...nominal, abatimento_max_mm: undefined }).abatimento_conforme).toBeNull();
  });

  it("declara abatimento_min_mm e abatimento_max_mm obrigatórios 0–250 mm", () => {
    for (const nome of ["abatimento_min_mm", "abatimento_max_mm"]) {
      const f = FE08_TRACAO_FLEXAO.atributos.find((a) => a.name === nome);
      expect(f).toMatchObject({ required: true, min: 0, max: 250, decimals: 0 });
    }
  });

  it("carga do CP1 ausente: tf_cp1 null, mas adotada usa cp2 (max ignora null)", () => {
    const semCarga = {
      ...nominal,
      tf_tabela: {
        values: {
          cp1: { carga_kgf: null, largura_mm: 150, altura_mm: 150 },
          cp2: { carga_kgf: 1800, largura_mm: 150, altura_mm: 150 },
        },
      },
    };
    const r = calcular(FE08_TRACAO_FLEXAO, semCarga);
    expect(r.tf_cp1_tensao_mpa).toBeNull();
    // _safe_eval max() filtra não-numéricos (toNums) — max(null, 2.35) = 2.35,
    // não null. Documentado aqui para não ser lido como bug futuro.
    expect(r.tf_tensao_adotada_mpa).toBeCloseTo(2.35, 2);
  });
});
