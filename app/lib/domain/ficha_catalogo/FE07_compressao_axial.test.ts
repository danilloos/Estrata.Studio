/**
 * Testes da spec FE07 — Compressão Axial de CPs Cilíndricos (T-67).
 *
 * O fator de correção h/d (polinômio ABNT NBR 7680) é validado contra os
 * 2 pontos de referência do fator:
 *   h/d = 2 (padrão) → fator = 1,00 (extração: "2 → 1")
 *   h/d = 1           → fator = 0,86 (extração: "1 → 0.86")
 * O polinômio reproduzir esses 2 pontos exatos é a evidência de que a
 * substituição closed-form (em vez do VLOOKUP de 101 linhas) é fiel.
 */
import { describe, it, expect } from "vitest";
import { FE07_COMPRESSAO_AXIAL } from "./FE07_compressao_axial";
import { calcular, buildZodSchema, validar } from "./_helpers";
import { FICHA_CATALOG } from "./index";

describe("FE07 — estrutura da spec", () => {
  it("fe_code = 'FE07', familia = 'concreto_portland'", () => {
    expect(FE07_COMPRESSAO_AXIAL.fe_code).toBe("FE07");
    expect(FE07_COMPRESSAO_AXIAL.familia).toBe("concreto_portland");
  });

  it("tem 14 fórmulas (5 por CP e 4 do exemplar)", () => {
    expect(FE07_COMPRESSAO_AXIAL.formulas).toHaveLength(14);
  });

  it("outputs de fórmula são únicos", () => {
    const outputs = FE07_COMPRESSAO_AXIAL.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("registrada em FICHA_CATALOG", () => {
    expect(FICHA_CATALOG.FE07).toBe(FE07_COMPRESSAO_AXIAL);
  });

  it("buildZodSchema não lança (schema válido)", () => {
    expect(() => buildZodSchema(FE07_COMPRESSAO_AXIAL)).not.toThrow();
  });

  it("campo material é select com 2 opções (concreto/estabilizado)", () => {
    const campo = FE07_COMPRESSAO_AXIAL.atributos.find((c) => c.name === "material");
    expect(campo?.tipo).toBe("select");
    expect(campo?.options?.map((o) => o.value)).toEqual(["concreto", "estabilizado"]);
  });
});

describe("FE07 — fator de correção h/d (polinômio ABNT NBR 7680)", () => {
  const base = {
    material: "concreto",
    fck_projeto_mpa: 15,
    fc_tabela: {
      values: {
        cp1: { carga_kgf: 15000, diametro_cm: 10, altura_cm: 20 }, // h/d = 2
        cp2: { carga_kgf: 12000, diametro_cm: 15, altura_cm: 15 }, // h/d = 1
      },
    },
  };

  it("h/d = 2 (padrão) → fator ≈ 1,00 (ponto de referência)", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, base);
    expect(r.fc_cp1_relacao_hd).toBe(2);
    expect(r.fc_cp1_fator_correcao).toBeCloseTo(1.0, 2);
  });

  it("h/d = 1 → fator ≈ 0,86 (ponto de referência)", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, base);
    expect(r.fc_cp2_relacao_hd).toBe(1);
    expect(r.fc_cp2_fator_correcao).toBeCloseTo(0.86, 2);
  });

  it("material = 'estabilizado' → fator sempre 1, mesmo com h/d ≠ 2", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, { ...base, material: "estabilizado" });
    expect(r.fc_cp1_fator_correcao).toBe(1);
    expect(r.fc_cp2_fator_correcao).toBe(1);
  });
});

describe("FE07 — calcular() tensão e adoção", () => {
  const nominal = {
    material: "concreto",
    fck_projeto_mpa: 15,
    fc_tabela: {
      values: {
        cp1: { carga_kgf: 15000, diametro_cm: 10, altura_cm: 20 },
        cp2: { carga_kgf: 12000, diametro_cm: 15, altura_cm: 15 },
      },
    },
  };

  // NBR 5739:2018 fc = 4F/(πD²), F em N, D em mm: kgf×9,80665 (N) e cm²×100 (mm²).
  // A = π(d/2)² = 3,1416×25 = 78,54 cm²; σ = 15000×9,80665/(78,54×100) ≈ 18,73 MPa; ×fator 1,00
  it("fc_cp1_tensao_corrigida_mpa ≈ 18,73 (NBR 5739:2018 fc = 4F/(πD²), fator 1,00; antes 19,48)", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, nominal);
    expect(r.fc_cp1_tensao_corrigida_mpa).toBeCloseTo(18.73, 1);
  });

  // A = π(7,5)² = 176,71 cm²; σ = 12000×9,80665/(176,71×100) ≈ 6,66 MPa; ×fator 0,86 ≈ 5,73
  it("fc_cp2_tensao_corrigida_mpa ≈ 5,73 (NBR 5739:2018 fc = 4F/(πD²), fator 0,86; antes 5,96)", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, nominal);
    expect(r.fc_cp2_tensao_corrigida_mpa).toBeCloseTo(5.73, 1);
  });

  it("fc_tensao_adotada_mpa = MAX(cp1, cp2) — cp1 vence (18,73; NBR 5739:2018 fc = 4F/(πD²))", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, nominal);
    expect(r.fc_tensao_adotada_mpa).toBeCloseTo(18.73, 1);
  });

  it("regressão de unidade (NBR 5739:2018 fc = 4F/(πD²)): 54060 kgf, Ø 15 cm → 30,00 MPa (antes 31,19)", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, {
      ...nominal,
      fc_tabela: {
        values: {
          cp1: { carga_kgf: 54060, diametro_cm: 15, altura_cm: 30 },
          cp2: nominal.fc_tabela.values.cp2,
        },
      },
    });
    expect(r.fc_cp1_tensao_mpa).toBeCloseTo(30.0, 1);
  });

  it("fck_atendido = 1 quando tensão adotada ≥ fck de projeto", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, nominal);
    expect(r.fck_atendido).toBe(1);
  });

  it("fck_atendido = 0 quando tensão adotada < fck de projeto", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, { ...nominal, fck_projeto_mpa: 30 });
    expect(r.fck_atendido).toBe(0);
  });

  it("aos 7 dias compara com a curva, não com o fck de 28 dias (DECISÃO-461)", () => {
    // fck 25 aos 7 dias: 25 × 0,607 = 15,2 MPa. O exemplar tem 18,7 MPa.
    const r = calcular(FE07_COMPRESSAO_AXIAL, { ...nominal, fck_projeto_mpa: 25, idade_dias: 7 });
    expect(r.fc_esperada_mpa).toBe(15.2);
    expect(r.fck_atendido).toBe(1);
    expect(calcular(FE07_COMPRESSAO_AXIAL, { ...nominal, fck_projeto_mpa: 25, idade_dias: 28 }).fck_atendido).toBe(0);
    expect(calcular(FE07_COMPRESSAO_AXIAL, { ...nominal, fck_projeto_mpa: 40, idade_dias: 7 }).fck_atendido).toBe(0);
  });

  it("propaga null quando diâmetro do CP1 ausente (divisão por zero/NaN)", () => {
    const semDiametro = {
      ...nominal,
      fc_tabela: {
        values: {
          cp1: { carga_kgf: 15000, diametro_cm: null, altura_cm: 20 },
          cp2: nominal.fc_tabela.values.cp2,
        },
      },
    };
    const r = calcular(FE07_COMPRESSAO_AXIAL, semDiametro);
    expect(r.fc_cp1_relacao_hd).toBeNull();
    expect(r.fc_cp1_tensao_corrigida_mpa).toBeNull();
  });
});

// T-187 Task 13 — SPECS §Qualidade-Formulas-R3 §7 (Ruling R3-6)
describe("FE07 — T-187 validações, atributos informativos e fck sobre fc arredondado", () => {
  const cp = (altura: number, diametro = 10) => ({
    carga_kgf: 15000,
    diametro_cm: diametro,
    altura_cm: altura,
  });
  const comTabela = (cp1: ReturnType<typeof cp>, cp2 = cp(20)) => ({
    material: "concreto",
    fck_projeto_mpa: 15,
    fc_tabela: { values: { cp1, cp2 } },
  });
  const msgHd = "h/d fora de 1,00–2,06: o fator de correção da Tab. 2 não se aplica";

  it("h/d 0,95 → alerta em fc_tabela", () => {
    const r = validar(FE07_COMPRESSAO_AXIAL, comTabela(cp(9.5)));
    expect(r).toContainEqual({ campo: "fc_tabela", severidade: "alerta", mensagem: msgHd });
  });

  it("h/d 1,5 → sem alerta de h/d", () => {
    const r = validar(FE07_COMPRESSAO_AXIAL, comTabela(cp(15)));
    expect(r.filter((i) => i.campo === "fc_tabela")).toEqual([]);
  });

  it("h/d 2,06 e 1,00 (limites) → sem alerta; 2,10 no CP2 → alerta", () => {
    expect(validar(FE07_COMPRESSAO_AXIAL, comTabela(cp(20.6), cp(10)))).toEqual([]);
    const r = validar(FE07_COMPRESSAO_AXIAL, comTabela(cp(20), cp(21)));
    expect(r.map((i) => i.campo)).toContain("fc_tabela");
  });

  it("tabela vazia → sem alerta de h/d", () => {
    const r = validar(FE07_COMPRESSAO_AXIAL, { material: "concreto", fck_projeto_mpa: 15 });
    expect(r.filter((i) => i.campo === "fc_tabela")).toEqual([]);
  });

  const idade28 = (ruptura: string) => ({
    ...comTabela(cp(20)),
    idade_dias: 28,
    data_moldagem: "2026-01-01T08:00",
    data_ruptura: ruptura,
  });
  // 28 d = 672 h após 2026-01-01T08:00 → 2026-01-29T08:00

  it("idade 28 d com ruptura 26 h fora do esperado → alerta em data_ruptura (NBR 5739:2018 Tab. 1)", () => {
    const r = validar(FE07_COMPRESSAO_AXIAL, idade28("2026-01-30T10:00"));
    const alerta = r.find((i) => i.campo === "data_ruptura");
    expect(alerta?.severidade).toBe("alerta");
    expect(alerta?.mensagem).toContain("NBR 5739:2018 Tab. 1");
  });

  it("idade 28 d com ruptura 20 h fora do esperado → sem alerta", () => {
    const r = validar(FE07_COMPRESSAO_AXIAL, idade28("2026-01-30T04:00"));
    expect(r.filter((i) => i.campo === "data_ruptura")).toEqual([]);
  });

  it("idade 1 d ± 0,5 h: 30 min passa, 45 min alerta", () => {
    const base = { ...comTabela(cp(20)), idade_dias: 1, data_moldagem: "2026-01-01T08:00" };
    const ok = validar(FE07_COMPRESSAO_AXIAL, { ...base, data_ruptura: "2026-01-02T08:30" });
    const ruim = validar(FE07_COMPRESSAO_AXIAL, { ...base, data_ruptura: "2026-01-02T08:45" });
    expect(ok.filter((i) => i.campo === "data_ruptura")).toEqual([]);
    expect(ruim.filter((i) => i.campo === "data_ruptura")).toHaveLength(1);
  });

  it("idade fora da lista da Tab. 1 (14 d) ou datas ausentes → sem validação", () => {
    const base = { ...comTabela(cp(20)), data_moldagem: "2026-01-01", data_ruptura: "2026-03-01" };
    expect(validar(FE07_COMPRESSAO_AXIAL, { ...base, idade_dias: 14 })).toEqual([]);
    expect(
      validar(FE07_COMPRESSAO_AXIAL, { ...base, idade_dias: 28, data_moldagem: undefined })
    ).toEqual([]);
    expect(
      validar(FE07_COMPRESSAO_AXIAL, { ...base, idade_dias: 28, data_ruptura: "lixo" })
    ).toEqual([]);
  });

  it("classe_prensa (1/2/3) e tipo_capeamento são selects opcionais", () => {
    const todos = [...FE07_COMPRESSAO_AXIAL.atributos, ...FE07_COMPRESSAO_AXIAL.resultado_bruto];
    const prensa = todos.find((c) => c.name === "classe_prensa");
    const cap = todos.find((c) => c.name === "tipo_capeamento");
    expect(prensa?.tipo).toBe("select");
    expect(prensa?.required).toBe(false);
    expect(prensa?.options?.map((o) => o.value)).toEqual(["1", "2", "3"]);
    expect(prensa?.tooltip).toBe("NBR 5739:2018 §4 — classe da máquina de ensaio");
    expect(cap?.tipo).toBe("select");
    expect(cap?.required).toBe(false);
    expect(cap?.options?.map((o) => o.value)).toEqual([
      "enxofre",
      "neoprene",
      "retificado",
      "pasta_cimento",
      "outro",
    ]);
  });

  it("fc_tabela.tooltip_long aponta o testemunho para a ficha da T-185", () => {
    const t = FE07_COMPRESSAO_AXIAL.resultado_bruto.find((c) => c.name === "fc_tabela");
    expect(t?.tooltip_long).toContain("→ ficha própria na T-185");
    expect(t?.tooltip_long).toContain("ABNT NBR 7680-1:2015 (k1–k4), não esta tabela");
  });

  // fck_projeto 30; A = 3,1416 × 7,5² = 176,715 cm²; 53989 kgf → 29,960 MPa, 53953 kgf → 29,940 MPa
  const comCarga = (carga_kgf: number) => ({
    material: "concreto",
    fck_projeto_mpa: 30,
    fc_tabela: {
      values: {
        cp1: { carga_kgf, diametro_cm: 15, altura_cm: 30 },
        cp2: { carga_kgf: 1000, diametro_cm: 15, altura_cm: 30 },
      },
    },
  });

  it("fc 29,96 com fck 30 → arredonda 30,0 → fck_atendido = 1 (R3-6)", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, comCarga(53989));
    expect(r.fc_tensao_adotada_mpa).toBeCloseTo(29.96, 2);
    expect(r.fck_atendido).toBe(1);
  });

  it("fc 29,94 com fck 30 → arredonda 29,9 → fck_atendido = 0", () => {
    const r = calcular(FE07_COMPRESSAO_AXIAL, comCarga(53953));
    expect(r.fc_tensao_adotada_mpa).toBeCloseTo(29.94, 2);
    expect(r.fck_atendido).toBe(0);
  });
});
