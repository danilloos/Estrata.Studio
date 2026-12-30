/**
 * Testes da spec FE34 — Rice Test (T-40.NN.1 · T-182 · T-187).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, titulo, norma, campos, 11 fórmulas)
 *   - Três determinações (table_replicates) → Gmm por determinação, Gmm médio,
 *     réplicas ± 0,020 (DNIT 427/2020-ME §8 a) e agregado poroso (A_sss, §6)
 *   - Fórmulas derivadas (kg/m³, volume, Vv, faixa, referência 25 °C)
 *   - Integração com `getSpec` (lookup)
 *
 * Spec referência: SPECS-Pavicycle.studio.md §Qualidade-Formulas-R3 §5.
 * Norma: DNIT 427/2020-ME §6, §7 Eq. 1–2, §8 a (Ruling R3-2).
 */
import { describe, it, expect } from "vitest";
import { FE34_RICE } from "./FE34_rice";
import { calcular, validar, getSpec } from "./_helpers";
import { FICHA_CATALOG } from "./index";
import type { FichaSpec } from "./_types";

/** Valor aninhado de `determinacoes` (table_replicates): values[det][A|B|C|A_sss]. */
type Det = { A: number | null; B: number | null; C: number | null; A_sss?: number | null };
function dets(d1: Det | null, d2: Det | null, d3: Det | null) {
  const col = (d: Det | null) => (d ? { A_sss: null, ...d } : {});
  return { values: { det1: col(d1), det2: col(d2), det3: col(d3) } };
}

/** Caso do consolidado T-182: A = 1225, B = 7500, C = 8225 → A + B − C = 500 → Gmm 2,450. */
const D_OK: Det = { A: 1225, B: 7500, C: 8225 };

// ----------------------------------------------------------------------------
// Estrutura
// ----------------------------------------------------------------------------

describe("FE34 — estrutura da spec", () => {
  it("fe_code = 'FE34', familia = 'misturas_asfalticas'", () => {
    expect(FE34_RICE.fe_code).toBe("FE34");
    expect(FE34_RICE.familia).toBe("misturas_asfalticas");
  });

  it("titulo + norma + descricao não vazios", () => {
    expect(FE34_RICE.titulo.length).toBeGreaterThan(0);
    expect(FE34_RICE.norma_principal.length).toBeGreaterThan(0);
    expect(FE34_RICE.descricao_brief.length).toBeGreaterThan(0);
  });

  it("tem exatamente 11 fórmulas", () => {
    expect(FE34_RICE.formulas).toHaveLength(11);
  });

  it("regras_r inclui R1 e R3 (cross-ref spec §3)", () => {
    expect(FE34_RICE.regras_r).toContain("R1");
    expect(FE34_RICE.regras_r).toContain("R3");
  });

  it("todos os outputs de fórmula são únicos", () => {
    const outputs = FE34_RICE.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("todas as fórmulas têm id + output + formula_expr + norma não-vazios", () => {
    for (const f of FE34_RICE.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.norma).toBeTruthy();
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("todos os campos têm name + label + tipo válidos", () => {
    const all = [...FE34_RICE.atributos, ...FE34_RICE.resultado_bruto];
    for (const c of all) {
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.label.length).toBeGreaterThan(0);
      expect([
        "text",
        "number",
        "date",
        "time",
        "datetime",
        "select",
        "multiselect",
        "boolean",
        "table_9peneiras",
        "table_replicates",
        "polynomial_lookup",
        "formula_output",
      ]).toContain(c.tipo);
    }
  });

  it("determinacoes é table_replicates obrigatória com det1..det3 × A, B, C, A_sss (alias rice)", () => {
    const campo = FE34_RICE.resultado_bruto.find((c) => c.name === "determinacoes");
    expect(campo?.tipo).toBe("table_replicates");
    expect(campo?.required).toBe(true);
    expect(campo?.tableConfig).toMatchObject({
      cols: ["det1", "det2", "det3"],
      rows: ["A", "B", "C", "A_sss"],
      aliasPrefix: "rice",
    });
    expect(campo?.tooltip?.length ?? 0).toBeLessThanOrEqual(120);
  });

  it("não há mais os inputs de massa avulsos nem fator de calibração/D (fora da DNIT 427)", () => {
    const nomes = FE34_RICE.resultado_bruto.map((c) => c.name);
    for (const n of [
      "massa_amostra_seca_A",
      "massa_pic_cheio_agua_B",
      "massa_pic_amostra_cheio_agua_C",
      "massa_amostra_submersa_D",
      "fator_calibracao_pic",
    ]) {
      expect(nomes).not.toContain(n);
    }
  });

  it("outputs_principais são exatamente gmm, gmm_replicas_status, densidade_maxima_teorica_kgm3, faixa_gmm_valida (e saídas de fórmula)", () => {
    expect(FE34_RICE.outputs_principais).toEqual([
      "gmm",
      "gmm_replicas_status",
      "densidade_maxima_teorica_kgm3",
      "faixa_gmm_valida",
    ]);
    const saidas = FE34_RICE.formulas.map((f) => f.output);
    for (const o of FE34_RICE.outputs_principais ?? []) expect(saidas).toContain(o);
    for (const o of ["gmm_det1", "gmm_det2", "gmm_det3", "gmm_desvio_max"]) {
      expect(saidas).toContain(o);
    }
  });
});

// ----------------------------------------------------------------------------
// Três determinações — Gmm médio e réplicas (DNIT 427/2020-ME §7 Eq. 1, §8 a)
// ----------------------------------------------------------------------------

describe("FE34 — três determinações (T-187, Ruling R3-2)", () => {
  const nominal = {
    determinacoes: dets(D_OK, D_OK, D_OK),
    densidade_agua_T: 0.9971,
    lim_gmm_replicas_max: 0.02, // default de norma (DNIT 427/2020-ME §8 a), injetado por ficha_gates
  };

  it("cada determinação 1225/7500/8225 → Gmm 2,450; média 2,450; réplicas ok (status 1)", () => {
    const r = calcular(FE34_RICE, nominal);
    expect(r.gmm_det1).toBeCloseTo(2.45, 6);
    expect(r.gmm_det2).toBeCloseTo(2.45, 6);
    expect(r.gmm_det3).toBeCloseTo(2.45, 6);
    expect(r.gmm).toBeCloseTo(2.45, 6);
    expect(r.gmm_desvio_max).toBeCloseTo(0, 6);
    expect(r.gmm_replicas_status).toBe(1);
  });

  it("det3 com C = 8230 → Gmm 2,4747; desvio 0,016 em relação à média → ainda status 1", () => {
    const r = calcular(FE34_RICE, {
      ...nominal,
      determinacoes: dets(D_OK, D_OK, { ...D_OK, C: 8230 }),
    });
    // 1225 / (1225 + 7500 − 8230) = 1225 / 495
    expect(r.gmm_det3).toBeCloseTo(2.4747, 4);
    expect(r.gmm).toBeCloseTo((2.45 + 2.45 + 1225 / 495) / 3, 6);
    expect(r.gmm_desvio_max).toBeCloseTo(1225 / 495 - (r.gmm as number), 6);
    expect(r.gmm_desvio_max).toBeCloseTo(0.016, 3);
    expect(r.gmm_replicas_status).toBe(1);
  });

  it("det3 com C = 8235 → Gmm 2,5; desvio > 0,020 → status 0", () => {
    const r = calcular(FE34_RICE, {
      ...nominal,
      determinacoes: dets(D_OK, D_OK, { ...D_OK, C: 8235 }),
    });
    expect(r.gmm_det3).toBeCloseTo(2.5, 6);
    expect(r.gmm_desvio_max).toBeGreaterThan(0.02);
    expect(r.gmm_replicas_status).toBe(0);
  });

  it("fronteira de 0,020: desvio logo abaixo → status 1; logo acima → status 0", () => {
    // Det1 = Det2 = 1000/500 = 2,000; Det3 = 1000/den3. Desvio máx = (2/3)·(Gmm3 − 2).
    // Igualdade exata a 0,020 exige Gmm3 = 2,030 (den3 = 492,6108…), inalcançável
    // em ponto flutuante sem ruído; a fronteira é testada com margem de ±0,1 g em den3.
    const base: Det = { A: 1000, B: 7500, C: 8000 }; // A + B − C = 500
    const r = (C3: number) =>
      calcular(FE34_RICE, {
        ...nominal,
        determinacoes: dets(base, base, { ...base, C: C3 }),
      });
    // C3 = 8007,3 → den3 = 492,7 → Gmm3 ≈ 2,02963 → desvio ≈ 0,01975 (≤ 0,020)
    expect(r(8007.3).gmm_desvio_max).toBeLessThan(0.02);
    expect(r(8007.3).gmm_replicas_status).toBe(1);
    // C3 = 8007,5 → den3 = 492,5 → Gmm3 ≈ 2,03046 → desvio ≈ 0,02030 (> 0,020)
    expect(r(8007.5).gmm_desvio_max).toBeGreaterThan(0.02);
    expect(r(8007.5).gmm_replicas_status).toBe(0);
  });

  it("A_sss na det1 (agregado poroso): 1225 / (1235 + 7500 − 8225) = 2,4020 — A_sss só no denominador", () => {
    const r = calcular(FE34_RICE, {
      ...nominal,
      determinacoes: dets({ ...D_OK, A_sss: 1235 }, D_OK, D_OK),
    });
    expect(r.gmm_det1).toBeCloseTo(1225 / 510, 6);
    expect(r.gmm_det1).toBeCloseTo(2.402, 3);
    // As outras determinações (sem A_sss) seguem a Eq. 1 pura.
    expect(r.gmm_det2).toBeCloseTo(2.45, 6);
  });

  it("A_sss em branco (null) cai em A: mesma Eq. 1 do Rice clássico", () => {
    const r = calcular(FE34_RICE, {
      ...nominal,
      determinacoes: dets({ ...D_OK, A_sss: null }, D_OK, D_OK),
    });
    expect(r.gmm_det1).toBeCloseTo(2.45, 6);
  });

  it("só 2 determinações: gmm = média das 2, mas gmm_replicas_status = null (nunca 1 com menos de 3)", () => {
    const r = calcular(FE34_RICE, { ...nominal, determinacoes: dets(D_OK, D_OK, null) });
    expect(r.gmm_det3).toBeNull();
    expect(r.gmm).toBeCloseTo(2.45, 6);
    expect(r.gmm_replicas_status).toBeNull();
  });

  it("só 1 determinação: gmm = a própria, status null", () => {
    const r = calcular(FE34_RICE, { ...nominal, determinacoes: dets(D_OK, null, null) });
    expect(r.gmm).toBeCloseTo(2.45, 6);
    expect(r.gmm_replicas_status).toBeNull();
  });

  it("sem determinacoes: tudo null", () => {
    const r = calcular(FE34_RICE, { densidade_agua_T: 0.9971 });
    expect(r.gmm).toBeNull();
    expect(r.gmm_replicas_status).toBeNull();
    expect(r.densidade_maxima_teorica_kgm3).toBeNull();
    expect(r.faixa_gmm_valida).toBeNull();
  });

  it("determinação com denominador 0 (C = A + B) → gmm_det null, sem erro", () => {
    const r = calcular(FE34_RICE, {
      ...nominal,
      determinacoes: dets({ A: 2000, B: 3500, C: 5500 }, D_OK, D_OK),
    });
    expect(r.gmm_det1).toBeNull();
    expect(r.gmm).toBeCloseTo(2.45, 6);
    expect(r.gmm_replicas_status).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// Fórmulas derivadas — casos nominais + edge
// ----------------------------------------------------------------------------

describe("FE34 — fórmulas derivadas (execução real)", () => {
  // Math limpa: A=2000, B=3500, C=4700 → Gmm = 2,500 nas três determinações.
  const D_LIMPA: Det = { A: 2000, B: 3500, C: 4700 };
  const nominal = {
    determinacoes: dets(D_LIMPA, D_LIMPA, D_LIMPA),
    temperatura_agua: 25,
    densidade_agua_T: 1.0, // simplificação p/ matemática limpa (real 25°C = 0.997)
    gmb_referencia: 2.45,
  };

  it("gmm: 2000 / (2000 + 3500 − 4700) = 2,5 (DNIT 427/2020-ME Eq. 1)", () => {
    expect(calcular(FE34_RICE, nominal).gmm).toBe(2.5);
  });

  it("gmm propaga null quando A ausente nas três determinações", () => {
    const sem = { ...D_LIMPA, A: null };
    expect(calcular(FE34_RICE, { ...nominal, determinacoes: dets(sem, sem, sem) }).gmm).toBeNull();
  });

  it("densidade_maxima_teorica_kgm3: 2,5 × 1,0 × 1000 = 2500 (Eq. 2)", () => {
    expect(calcular(FE34_RICE, nominal).densidade_maxima_teorica_kgm3).toBe(2500);
  });

  it("volume_amostra_cm3 (média das três): (2000 + 3500 − 4700) / 1,0 = 800", () => {
    expect(calcular(FE34_RICE, nominal).volume_amostra_cm3).toBe(800);
  });

  it("vv_pct: (2,5 − 2,45) / 2,5 × 100 = 2,0", () => {
    expect(calcular(FE34_RICE, nominal).vv_pct).toBeCloseTo(2.0, 5);
  });

  it("vv_pct retorna null quando gmb_referencia ausente", () => {
    const { gmb_referencia: _omit, ...semGmb } = nominal;
    expect(calcular(FE34_RICE, semGmb).vv_pct).toBeNull();
  });

  it("faixa_gmm_valida: 2,5 está em [2,0; 2,8] → 1", () => {
    expect(calcular(FE34_RICE, nominal).faixa_gmm_valida).toBe(1);
  });

  it("faixa_gmm_valida: Gmm fora da faixa → 0", () => {
    const alto: Det = { A: 2000, B: 3500, C: 5400 }; // denom = 100 → Gmm = 20
    const r = calcular(FE34_RICE, { ...nominal, determinacoes: dets(alto, alto, alto) });
    expect(r.faixa_gmm_valida).toBe(0);
  });

  it("densidade_referencia_25c: 2,5 × 0,9971 ≈ 2,49275", () => {
    expect(calcular(FE34_RICE, nominal).densidade_referencia_25c).toBeCloseTo(2.49275, 4);
  });

  it("gmm é adimensional: ρw(T) não entra (ρw = 0,997 → mesmo 2,5)", () => {
    expect(calcular(FE34_RICE, { ...nominal, densidade_agua_T: 0.997 }).gmm).toBe(2.5);
  });
});

// ----------------------------------------------------------------------------
// T-182 — DNIT 427/2020-ME (Gmm adimensional, Eq. 1 e Eq. 2)
// ----------------------------------------------------------------------------

describe("FE34 — DNIT 427/2020-ME (T-182)", () => {
  const rice427 = {
    determinacoes: dets(D_OK, D_OK, D_OK),
    densidade_agua_T: 0.9971,
  };

  it("densidade_maxima_teorica_kgm3 segue Eq. 2: 2,450 × 0,9971 × 1000 = 2442,895", () => {
    expect(calcular(FE34_RICE, rice427).densidade_maxima_teorica_kgm3).toBeCloseTo(2442.895, 3);
  });

  it("volume_amostra_cm3 (indicador interno): 500 / 0,9971 = 501,454 cm³", () => {
    expect(calcular(FE34_RICE, rice427).volume_amostra_cm3).toBeCloseTo(501.454, 3);
  });

  it("densidade_referencia_25c segue Eq. 2: 0,9971 × 2,450 = 2,442895 (independe de ρw(T))", () => {
    expect(calcular(FE34_RICE, rice427).densidade_referencia_25c).toBeCloseTo(2.442895, 6);
    expect(
      calcular(FE34_RICE, { ...rice427, densidade_agua_T: 0.997 }).densidade_referencia_25c
    ).toBeCloseTo(2.442895, 6);
  });

  it("vv_pct com Gmm 2,450 e Gmb 2,350 = 100·(1 − 2,350/2,450) = 4,08 % (DNIT 449/2024-PRO Eq. 7)", () => {
    const r = calcular(FE34_RICE, { ...rice427, gmb_referencia: 2.35 });
    expect(r.vv_pct).toBeCloseTo(4.0816, 3);
  });

  it("norma_principal cita DNIT 427/2020-ME", () => {
    expect(FE34_RICE.norma_principal).toBe("DNIT 427/2020-ME");
  });

  it("densidade_agua_T default = 0,9971 com 4 casas (DNIT 427/2020-ME Nota 3, água a 25 °C)", () => {
    const campo = FE34_RICE.resultado_bruto.find((c) => c.name === "densidade_agua_T");
    expect(campo?.default).toBe(0.9971);
    expect(campo?.decimals).toBe(4);
  });

  it("nenhum texto da spec diz 'mantido para fichas antigas' ou 'Pendente T-187'", () => {
    expect(JSON.stringify(FE34_RICE)).not.toMatch(/fichas antigas|Pendente T-187/);
  });
});

// ----------------------------------------------------------------------------
// getSpec + FICHA_CATALOG lookup
// ----------------------------------------------------------------------------

describe("FE34 — lookup via getSpec / FICHA_CATALOG", () => {
  it("FICHA_CATALOG tem FE34 registrado", () => {
    expect(FICHA_CATALOG.FE34).toBe(FE34_RICE);
  });

  it("getSpec('FE34') retorna a spec", () => {
    expect(getSpec("FE34")).toBe(FE34_RICE);
  });

  it("getSpec case-insensitive: 'fe34', 'Fe34' resolvem", () => {
    expect(getSpec("fe34")).toBe(FE34_RICE);
    expect(getSpec("Fe34")).toBe(FE34_RICE);
  });

  it("getSpec(' FE34 ') trim whitespace", () => {
    expect(getSpec(" FE34 ")).toBe(FE34_RICE);
  });
});

// ----------------------------------------------------------------------------
// Validações
// ----------------------------------------------------------------------------

describe("FE34 — regras de validação", () => {
  it("validar(spec, valores) retorna lista (pode ser vazia)", () => {
    const result = validar(FE34_RICE as FichaSpec, { determinacoes: dets(D_OK, D_OK, D_OK) });
    expect(Array.isArray(result)).toBe(true);
  });
});

// ----------------------------------------------------------------------------
// T-227 S3a.3 — réplicas do Gmm configuráveis (lim_gmm_replicas_max)
// ----------------------------------------------------------------------------

describe("FE34 — lim_gmm_replicas_max (T-227 S3a.3)", () => {
  const base: Det = { A: 1000, B: 7500, C: 8000 };
  const det = { determinacoes: dets(base, base, { ...base, C: 8007.3 }), densidade_agua_T: 0.9971 };

  it("desvio ~0,0198: default 0,020 aprova; limite 0,015 reprova; 0,025 aprova", () => {
    expect(calcular(FE34_RICE, { ...det, lim_gmm_replicas_max: 0.02 }).gmm_replicas_status).toBe(1);
    expect(calcular(FE34_RICE, { ...det, lim_gmm_replicas_max: 0.015 }).gmm_replicas_status).toBe(0);
    expect(calcular(FE34_RICE, { ...det, lim_gmm_replicas_max: 0.025 }).gmm_replicas_status).toBe(1);
  });

  it("sem o limite no contexto, o status sai null (nunca aprova em silêncio)", () => {
    expect(calcular(FE34_RICE, det).gmm_replicas_status).toBeNull();
  });
});
