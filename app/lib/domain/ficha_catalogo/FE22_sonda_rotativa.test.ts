/**
 * Testes da spec FE22 — Compactação por Sonda Rotativa (T-40.NN.1).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, titulo, norma, campos, 10 fórmulas)
 *   - Shape dos campos (tipos válidos)
 *   - 10 fórmulas × casos nominais e edge (null/missing, GC abaixo/acima limite)
 *   - Integração com `calcular` (chain outputs → inputs)
 *   - Integração com `getSpec` (lookup)
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §3 (R4) e §12.
 * Norma: DNER-ME 164/94 (método alternativo).
 */
import { describe, it, expect } from "vitest";
import { FE22_SONDA_ROTATIVA } from "./FE22_sonda_rotativa";
import { calcular, validar, getSpec } from "./_helpers";
import { FICHA_CATALOG } from "./index";
import type { FichaSpec } from "./_types";

// ----------------------------------------------------------------------------
// Estrutura
// ----------------------------------------------------------------------------

describe("FE22 — estrutura da spec", () => {
  it("fe_code = 'FE22', familia = 'misturas_asfalticas'", () => {
    expect(FE22_SONDA_ROTATIVA.fe_code).toBe("FE22");
    expect(FE22_SONDA_ROTATIVA.familia).toBe("misturas_asfalticas");
  });

  it("titulo + norma + descricao não vazios", () => {
    expect(FE22_SONDA_ROTATIVA.titulo.length).toBeGreaterThan(0);
    expect(FE22_SONDA_ROTATIVA.norma_principal.length).toBeGreaterThan(0);
    expect(FE22_SONDA_ROTATIVA.descricao_brief.length).toBeGreaterThan(0);
  });

  it("tem exatamente 11 fórmulas (T-252: + vv_status)", () => {
    expect(FE22_SONDA_ROTATIVA.formulas).toHaveLength(11);
  });

  it("regras_r inclui R4 (cross-ref spec §3)", () => {
    expect(FE22_SONDA_ROTATIVA.regras_r).toContain("R4");
  });

  it("todos os outputs de fórmula são únicos", () => {
    const outputs = FE22_SONDA_ROTATIVA.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("todas as fórmulas têm id + output + formula_expr + norma não-vazios", () => {
    for (const f of FE22_SONDA_ROTATIVA.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.norma).toBeTruthy();
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("todos os campos têm name + label + tipo válidos", () => {
    const all = [
      ...FE22_SONDA_ROTATIVA.atributos,
      ...FE22_SONDA_ROTATIVA.resultado_bruto,
    ];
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
});

// ----------------------------------------------------------------------------
// 6 fórmulas — casos nominais + edge
// ----------------------------------------------------------------------------

describe("FE22 — fórmulas (execução real)", () => {
  // Setup nominal: sonda rotativa 150mm, CBUQ compactado a 98% (acima mínimo).
  // Math limpa: ρ_umida = 2.45, ρ_seca = 2.45 (w=0), GC = 98.0%.
  const nominal = {
    metodo_gc: "CILINDRO",
    massa_cilindro_vazio: 2500,
    massa_cilindro_cheio: 4950,
    volume_cilindro: 1000,
    umidade_material_pct: 0,
    densidade_maxima_teorica_gmm: 2.5,
    gmb_projeto: 2.5,
    lim_meta_gc_min: 97,
    lim_vol_gc_max: 100,
    lim_ms_absorcao_max_pct: 2,
  };

  // #1 — Densidade de campo úmida
  it("#1 densidade_campo_umida: (4950 - 2500) / 1000 = 2.45", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, nominal);
    expect(r.densidade_campo_umida).toBe(2.45);
  });

  it("#1 propagates null when volume_cilindro missing", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, {
      ...nominal,
      volume_cilindro: null,
    });
    expect(r.densidade_campo_umida).toBeNull();
  });

  // #2 — Densidade de campo seca (corrigida para umidade)
  it("#2 densidade_campo_seca (w=0): 2.45 / 1.0 = 2.45", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, nominal);
    expect(r.densidade_campo_seca).toBe(2.45);
  });

  it("#2 densidade_campo_seca (w=5%): 2.45 / 1.05 ≈ 2.3333", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, {
      ...nominal,
      umidade_material_pct: 5,
    });
    expect(r.densidade_campo_seca).toBeCloseTo(2.33333, 4);
  });

  // #3 — Grau de Compactação (R4)
  it("#3 gc_pct: (2.45 / 2.5) * 100 ≈ 98.0", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, nominal);
    expect(r.gc_pct).toBeCloseTo(98.0, 5);
  });

  it("#3 gc_pct retorna null quando gmb_projeto missing", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, {
      ...nominal,
      gmb_projeto: null,
    });
    expect(r.gc_pct).toBeNull();
  });

  // #4 — Vazios de campo
  it("#4 vazios_pct: 100 - 98 ≈ 2.0", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, nominal);
    expect(r.vazios_pct).toBeCloseTo(2.0, 5);
  });

  // #5 — Faixa 97–100 % (DNIT 031/2024-ES §7.3.1; sobre a Gmb de projeto)
  it("#5 gc_status: 97 <= 98 <= 100 → 1 (ok)", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, nominal);
    expect(r.gc_status).toBe(1);
  });

  it("#5 gc_status: GC abaixo do mínimo (88%) → 0 (alerta)", () => {
    // Massa cheio menor → densidade menor → GC menor
    const r = calcular(FE22_SONDA_ROTATIVA, {
      ...nominal,
      massa_cilindro_cheio: 4700, // ρ_umida = 2.2 → GC ≈ 88%
    });
    expect(r.gc_pct).toBeCloseTo(88.0, 5);
    expect(r.gc_status).toBe(0);
  });

  // #6 — Massa material líquida
  it("#6 massa_material_liquida: 4950 - 2500 = 2450", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, nominal);
    expect(r.massa_material_liquida).toBe(2450);
  });

  // Edge case: divisão por zero (volume = 0)
  it("#1 densidade_campo_umida retorna null quando volume = 0", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, {
      ...nominal,
      volume_cilindro: 0,
    });
    expect(r.densidade_campo_umida).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// T-182 — DNIT 428/2022-ME §7.4 Eq. 12 e DNIT 031/2024-ES §7.3.1
// ----------------------------------------------------------------------------

describe("FE22 — DNIT 428/2022-ME / DNIT 031/2024-ES (T-182)", () => {
  const cpExtraido = {
    metodo_gc: "CP_EXTRAIDO",
    cp_massa_ar: 1175,
    cp_massa_ssd: 1180,
    cp_massa_imersa: 680,
    densidade_maxima_teorica_gmm: 2.45,
  };

  it("vazios_pct segue DNIT 428/2022-ME §7.4 Eq. 12: (1 − 2,350/2,450) × 100 = 4,082", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, cpExtraido);
    expect(r.densidade_campo_seca).toBeCloseTo(2.35, 6);
    expect(r.vazios_pct).toBeCloseTo(4.0816, 3);
  });

  it("vazios_pct não depende de gc_pct (GC na base Gmb de projeto, T-187)", () => {
    const f = FE22_SONDA_ROTATIVA.formulas.find((x) => x.id === "FE22_vazios_pct");
    expect(f?.formula_expr).not.toContain("gc_pct");
    expect(f?.vars.map((v) => v.campo)).not.toContain("gc_pct");
  });

  it("norma_principal cita DNIT 428/2022-ME e DNIT 031/2024-ES", () => {
    expect(FE22_SONDA_ROTATIVA.norma_principal).toContain("DNIT 428/2022-ME");
    expect(FE22_SONDA_ROTATIVA.norma_principal).toContain("DNIT 031/2024-ES");
  });

  it("metodo_gc default = CP_EXTRAIDO (testemunho por sonda rotativa, DNIT 031/2024-ES §7.3.1; política do cliente, asfalto 14 proíbe anéis)", () => {
    const campo = FE22_SONDA_ROTATIVA.atributos.find((c) => c.name === "metodo_gc");
    expect(campo?.default).toBe("CP_EXTRAIDO");
    const r = calcular(FE22_SONDA_ROTATIVA, { ...cpExtraido, metodo_gc: campo?.default });
    expect(r.densidade_campo_umida).toBeCloseTo(2.35, 6); // 1175 / 500
  });
});

// ----------------------------------------------------------------------------
// T-187 — GC pela Gmb de projeto, espessura, absorção (SPECS §Qualidade-Formulas-R3 §3)
// ----------------------------------------------------------------------------

describe("FE22 — GC/espessura/absorção (T-187)", () => {
  // CP extraído: Gmb = 1200 / (1210 - 700) = 2,3529
  const cp = {
    metodo_gc: "CP_EXTRAIDO",
    cp_massa_ar: 1200,
    cp_massa_imersa: 700,
    cp_massa_ssd: 1210,
    densidade_maxima_teorica_gmm: 2.55,
    gmb_projeto: 2.4,
    lim_meta_gc_min: 97,
    lim_vol_gc_max: 100,
    lim_ms_absorcao_max_pct: 2,
    lim_tol_espessura_pct: 5,
    altura_camada: 5.0,
  };

  it("gmb_projeto é campo obrigatório de resultado_bruto, após o Gmm", () => {
    const nomes = FE22_SONDA_ROTATIVA.resultado_bruto.map((c) => c.name);
    const campo = FE22_SONDA_ROTATIVA.resultado_bruto.find((c) => c.name === "gmb_projeto");
    expect(campo).toMatchObject({ tipo: "number", required: true, min: 1.5, max: 3.0, decimals: 3 });
    expect(nomes.indexOf("gmb_projeto")).toBe(nomes.indexOf("densidade_maxima_teorica_gmm") + 1);
  });

  it("gc_pct = Gmb campo / Gmb projeto: 2,3529 / 2,400 ≈ 98,04 → status 1", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, cp);
    expect(r.gc_pct).toBeCloseTo(98.04, 2);
    expect(r.gc_status).toBe(1);
  });

  it("gmb_projeto 2,450 → GC 96,04 → status 0", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, { ...cp, gmb_projeto: 2.45 });
    expect(r.gc_pct).toBeCloseTo(96.04, 2);
    expect(r.gc_status).toBe(0);
  });

  it("GC acima de 100 % → status 0 (teto da norma)", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, { ...cp, gmb_projeto: 2.3 });
    expect(r.gc_pct).toBeGreaterThan(100);
    expect(r.gc_status).toBe(0);
  });

  it("sem gmb_projeto → gc_pct e gc_status null (nunca finge aprovação)", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, { ...cp, gmb_projeto: null });
    expect(r.gc_pct).toBeNull();
    expect(r.gc_status).toBeNull();
  });

  it("sem lim_meta_gc_min → gc_status null", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, { ...cp, lim_meta_gc_min: null });
    expect(r.gc_pct).toBeCloseTo(98.04, 2);
    expect(r.gc_status).toBeNull();
  });

  // T-214 B-04 (DECISÃO-31): o veredito usa o GC com 1 casa — o mesmo número
  // que o laudo mostra. Antes, 96,96 % aparecia como 97,0 % e saía reprovado.
  describe("B-04 — veredito com o GC arredondado a 1 casa", () => {
    const gmbCampo = (calcular(FE22_SONDA_ROTATIVA, cp).gc_pct as number) * 2.4 / 100;
    const comGc = (gcAlvo: number) =>
      calcular(FE22_SONDA_ROTATIVA, { ...cp, gmb_projeto: gmbCampo / (gcAlvo / 100) });

    it("96,96 % (laudo: 97,0 %) → conforme", () => {
      const r = comGc(96.96);
      expect(r.gc_pct).toBeCloseTo(96.96, 6);
      expect(r.gc_status).toBe(1);
    });

    it("96,94 % (laudo: 96,9 %) → não conforme", () => {
      expect(comGc(96.94).gc_status).toBe(0);
    });

    it("100,04 % (laudo: 100,0 %) → conforme", () => {
      expect(comGc(100.04).gc_status).toBe(1);
    });

    it("100,06 % (laudo: 100,1 %) → não conforme", () => {
      expect(comGc(100.06).gc_status).toBe(0);
    });
  });

  it("vazios_pct inalterado (contra o Gmm): (1 − 2,3529/2,55) × 100 ≈ 7,73", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, cp);
    expect(r.vazios_pct).toBeCloseTo(7.73, 2);
  });

  it("absorção CP = 100·(1210−1200)/(1210−700) ≈ 1,96 → status 1", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, cp);
    expect(r.cp_absorcao_pct).toBeCloseTo(1.96, 2);
    expect(r.cp_absorcao_status).toBe(1);
  });

  it("absorção com SSD 1230 → 5,66 % → status 0", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, { ...cp, cp_massa_ssd: 1230 });
    expect(r.cp_absorcao_pct).toBeCloseTo(5.66, 2);
    expect(r.cp_absorcao_status).toBe(0);
  });

  it("método CILINDRO: absorção null (sem massas do CP)", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, {
      metodo_gc: "CILINDRO",
      massa_cilindro_vazio: 2500,
      massa_cilindro_cheio: 4950,
      volume_cilindro: 1000,
      umidade_material_pct: 0,
      gmb_projeto: 2.5,
      lim_meta_gc_min: 97,
      lim_vol_gc_max: 100,
      lim_ms_absorcao_max_pct: 2,
    });
    expect(r.cp_absorcao_pct).toBeNull();
    expect(r.cp_absorcao_status).toBeNull();
  });

  it("espessura 5,2 cm sobre 5,0 cm → desvio 4 % → status 1", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, { ...cp, espessura_cp_cm: 5.2 });
    expect(r.espessura_desvio_pct).toBeCloseTo(4, 6);
    expect(r.espessura_status).toBe(1);
  });

  it("espessura 5,3 cm sobre 5,0 cm → desvio 6 % → status 0", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, { ...cp, espessura_cp_cm: 5.3 });
    expect(r.espessura_desvio_pct).toBeCloseTo(6, 6);
    expect(r.espessura_status).toBe(0);
  });

  it("espessura abaixo da tolerância também reprova (4,7 cm → −6 %)", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, { ...cp, espessura_cp_cm: 4.7 });
    expect(r.espessura_status).toBe(0);
  });

  it("sem espessura_cp_cm → desvio e status null", () => {
    const r = calcular(FE22_SONDA_ROTATIVA, cp);
    expect(r.espessura_desvio_pct).toBeNull();
    expect(r.espessura_status).toBeNull();
  });

  it("outputs_principais referencia outputs existentes", () => {
    const outs = new Set(FE22_SONDA_ROTATIVA.formulas.map((f) => f.output));
    expect(FE22_SONDA_ROTATIVA.outputs_principais).toEqual([
      "gc_pct",
      "gc_status",
      "vazios_pct",
      "vv_status",
      "espessura_status",
      "cp_absorcao_status",
    ]);
    for (const o of FE22_SONDA_ROTATIVA.outputs_principais ?? []) expect(outs.has(o)).toBe(true);
  });

  it("nenhuma nota nem descrição fala em 'Pendente T-187'/'Até T-187'", () => {
    for (const f of FE22_SONDA_ROTATIVA.formulas) expect(f.nota ?? "").not.toContain("Pendente T-187");
    expect(FE22_SONDA_ROTATIVA.descricao_brief).not.toContain("Até T-187");
  });
});

// ----------------------------------------------------------------------------
// getSpec + FICHA_CATALOG lookup
// ----------------------------------------------------------------------------

describe("FE22 — lookup via getSpec / FICHA_CATALOG", () => {
  it("FICHA_CATALOG tem FE22 registrado", () => {
    expect(FICHA_CATALOG.FE22).toBe(FE22_SONDA_ROTATIVA);
  });

  it("getSpec('FE22') retorna a spec", () => {
    expect(getSpec("FE22")).toBe(FE22_SONDA_ROTATIVA);
  });

  it("getSpec case-insensitive: 'fe22', 'Fe22' resolvem", () => {
    expect(getSpec("fe22")).toBe(FE22_SONDA_ROTATIVA);
    expect(getSpec("Fe22")).toBe(FE22_SONDA_ROTATIVA);
  });
});

// ----------------------------------------------------------------------------
// Validações
// ----------------------------------------------------------------------------

describe("FE22 — regras de validação", () => {
  it("validar(spec, valores) retorna lista para GC nominal", () => {
    const result = validar(FE22_SONDA_ROTATIVA as FichaSpec, {
      massa_cilindro_vazio: 2500,
      massa_cilindro_cheio: 4950,
      volume_cilindro: 1000,
    });
    expect(Array.isArray(result)).toBe(true);
  });
});
