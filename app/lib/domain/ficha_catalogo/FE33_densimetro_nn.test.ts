/**
 * Testes da spec FE33 — Compactação por Densímetro Não-Nuclear (T-40.NN.1).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, titulo, norma, campos, 6 fórmulas)
 *   - Shape dos campos (tipos válidos)
 *   - 6 fórmulas × casos nominais e edge (null/missing, GC abaixo/acima limite)
 *   - Integração com `calcular` (chain outputs → inputs)
 *   - Integração com `getSpec` (lookup)
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §3 (R4) e §12.
 * Norma: ASTM D7757 (alternativa não-nuclear).
 */
import { describe, it, expect } from "vitest";
import { FE33_DENSIMETRO_NN } from "./FE33_densimetro_nn";
import { calcular, validar, getSpec } from "./_helpers";
import { FICHA_CATALOG } from "./index";
import type { FichaSpec } from "./_types";

// ----------------------------------------------------------------------------
// Estrutura
// ----------------------------------------------------------------------------

describe("FE33 — estrutura da spec", () => {
  it("fe_code = 'FE33', familia = 'misturas_asfalticas'", () => {
    expect(FE33_DENSIMETRO_NN.fe_code).toBe("FE33");
    expect(FE33_DENSIMETRO_NN.familia).toBe("misturas_asfalticas");
  });

  it("titulo + norma + descricao não vazios", () => {
    expect(FE33_DENSIMETRO_NN.titulo.length).toBeGreaterThan(0);
    expect(FE33_DENSIMETRO_NN.norma_principal.length).toBeGreaterThan(0);
    expect(FE33_DENSIMETRO_NN.descricao_brief.length).toBeGreaterThan(0);
  });

  it("tem exatamente 10 fórmulas", () => {
    expect(FE33_DENSIMETRO_NN.formulas).toHaveLength(10);
  });

  it("regras_r inclui R4 (cross-ref spec §3)", () => {
    expect(FE33_DENSIMETRO_NN.regras_r).toContain("R4");
  });

  it("todos os outputs de fórmula são únicos", () => {
    const outputs = FE33_DENSIMETRO_NN.formulas.map((f) => f.output);
    expect(new Set(outputs).size).toBe(outputs.length);
  });

  it("todas as fórmulas têm id + output + formula_expr + norma não-vazios", () => {
    for (const f of FE33_DENSIMETRO_NN.formulas) {
      expect(f.id.length).toBeGreaterThan(0);
      expect(f.output.length).toBeGreaterThan(0);
      expect(f.formula_expr.length).toBeGreaterThan(0);
      expect(f.norma).toBeTruthy();
      expect(f.vars.length).toBeGreaterThan(0);
    }
  });

  it("todos os campos têm name + label + tipo válidos", () => {
    const all = [
      ...FE33_DENSIMETRO_NN.atributos,
      ...FE33_DENSIMETRO_NN.resultado_bruto,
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
// 10 fórmulas — SPECS §Qualidade-Formulas-R3 §3 (T-187)
// ----------------------------------------------------------------------------

/** Valor aninhado de `leituras_tabela` (table_replicates): values[ponto][l1..l5]. */
function leituras(
  l1: number | null,
  l2: number | null,
  l3: number | null,
  l4: number | null,
  l5: number | null
) {
  return { values: { ponto: { l1, l2, l3, l4, l5 } } };
}

describe("FE33 — fórmulas (execução real)", () => {
  // Densímetro: média 2,302; offset +0,020; w 0,5 %; Gmb de projeto 2,350.
  const nominal = {
    metodo_gc: "DENSIMETRO",
    leituras_tabela: leituras(2.3, 2.31, 2.305, 2.295, 2.3),
    offset_calibracao_gcm3: 0.02,
    leitura_umidade_pct: 0.5,
    gmb_projeto: 2.35,
    lim_meta_gc_min: 97,
    lim_vol_gc_max: 100,
    lim_ms_absorcao_max_pct: 2,
    densidade_maxima_teorica_gmm: 2.45,
    desvio_padrao_calibracao_gcm3: 0.03,
    lim_calib_densimetro_max_gcm3: 0.04,
    massa_calibracao: 2.4,
    leitura_calibracao_diaria: 2.448, // +2,0 %
  };
  const SECA = (2.302 + 0.02) / 1.005 / 0.9971;

  it("leitura_densidade_umida = média das 5 leituras do ponto (2,302)", () => {
    const r = calcular(FE33_DENSIMETRO_NN, nominal);
    expect(r.leitura_densidade_umida).toBeCloseTo(2.302, 6);
    expect(r.densidade_campo_umida).toBeCloseTo(2.302, 6);
  });

  it("leitura_densidade_umida ignora leituras vazias (média de 4)", () => {
    const r = calcular(FE33_DENSIMETRO_NN, {
      ...nominal,
      leituras_tabela: leituras(2.3, 2.31, null, 2.3, 2.3),
    });
    expect(r.leitura_densidade_umida).toBeCloseTo(2.3025, 6);
  });

  it("leitura_densidade_umida é null sem nenhuma leitura", () => {
    const r = calcular(FE33_DENSIMETRO_NN, { ...nominal, leituras_tabela: undefined });
    expect(r.leitura_densidade_umida).toBeNull();
    expect(r.densidade_campo_seca).toBeNull();
    expect(r.gc_status).toBeNull();
  });

  it("densidade_campo_seca = ((média + offset)/(1+w/100))/0,9971 ≈ 2,3172", () => {
    const r = calcular(FE33_DENSIMETRO_NN, nominal);
    expect(r.densidade_campo_seca).toBeCloseTo(SECA, 6);
    expect(r.densidade_campo_seca).toBeCloseTo(2.3172, 3);
  });

  it("densidade_campo_seca sem offset (null) → null (offset é obrigatório)", () => {
    const r = calcular(FE33_DENSIMETRO_NN, { ...nominal, offset_calibracao_gcm3: null });
    expect(r.densidade_campo_seca).toBeNull();
  });

  it("gc_pct = seca / gmb_projeto × 100 ≈ 98,6 e gc_status = 1", () => {
    const r = calcular(FE33_DENSIMETRO_NN, nominal);
    expect(r.gc_pct).toBeCloseTo((SECA / 2.35) * 100, 6);
    expect(r.gc_pct).toBeCloseTo(98.6, 1);
    expect(r.gc_status).toBe(1);
  });

  it("gc_status = 0 quando o GC fica abaixo de lim_meta_gc_min", () => {
    const r = calcular(FE33_DENSIMETRO_NN, { ...nominal, lim_meta_gc_min: 99 });
    expect(r.gc_status).toBe(0);
  });

  it("gc_status = 0 quando o GC passa de 100 %", () => {
    const r = calcular(FE33_DENSIMETRO_NN, { ...nominal, gmb_projeto: 2.2 });
    expect(r.gc_pct as number).toBeGreaterThan(100);
    expect(r.gc_status).toBe(0);
  });

  it("sem gmb_projeto: gc_pct e gc_status saem null (nunca 1)", () => {
    const r = calcular(FE33_DENSIMETRO_NN, { ...nominal, gmb_projeto: null });
    expect(r.gc_pct).toBeNull();
    expect(r.gc_status).toBeNull();
  });

  it("sem lim_meta_gc_min: gc_status sai null", () => {
    const { lim_meta_gc_min: omitido, ...semLimite } = nominal;
    expect(omitido).toBe(97);
    const r = calcular(FE33_DENSIMETRO_NN, semLimite);
    expect(r.gc_status).toBeNull();
  });

  // T-214 B-04 (DECISÃO-31): mesmo critério da FE22 — o veredito usa o GC com
  // 1 casa, o número que o laudo mostra.
  describe("B-04 — veredito com o GC arredondado a 1 casa", () => {
    const comGc = (gcAlvo: number) =>
      calcular(FE33_DENSIMETRO_NN, { ...nominal, gmb_projeto: SECA / (gcAlvo / 100) });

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

  it("vazios_pct (densímetro) = (1 − seca/Gmm) × 100", () => {
    const r = calcular(FE33_DENSIMETRO_NN, nominal);
    expect(r.vazios_pct).toBeCloseTo((1 - SECA / 2.45) * 100, 6);
  });

  it("calibracao_status: desvio-padrão 0,03 → 1; 0,05 → 0; ausente → null", () => {
    expect(calcular(FE33_DENSIMETRO_NN, nominal).calibracao_status).toBe(1);
    expect(
      calcular(FE33_DENSIMETRO_NN, { ...nominal, desvio_padrao_calibracao_gcm3: 0.05 })
        .calibracao_status
    ).toBe(0);
    expect(
      calcular(FE33_DENSIMETRO_NN, { ...nominal, desvio_padrao_calibracao_gcm3: null })
        .calibracao_status
    ).toBeNull();
  });

  it("desvio_calibracao_pct: (2,448 − 2,4) / 2,4 × 100 = 2,0", () => {
    const r = calcular(FE33_DENSIMETRO_NN, nominal);
    expect(r.desvio_calibracao_pct).toBeCloseTo(2.0, 5);
  });

  it("desvio_calibracao_pct retorna null quando massa_calibracao missing ou 0", () => {
    expect(
      calcular(FE33_DENSIMETRO_NN, { ...nominal, massa_calibracao: null }).desvio_calibracao_pct
    ).toBeNull();
    expect(
      calcular(FE33_DENSIMETRO_NN, { ...nominal, massa_calibracao: 0 }).desvio_calibracao_pct
    ).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// Ramo CP extraído + absorção (DNIT 428/2022-ME)
// ----------------------------------------------------------------------------

describe("FE33 — ramo CP extraído e absorção (DNIT 428/2022-ME)", () => {
  const cp = {
    metodo_gc: "CP_EXTRAIDO",
    cp_massa_ar: 1175,
    cp_massa_ssd: 1180,
    cp_massa_imersa: 680,
    densidade_maxima_teorica_gmm: 2.45,
    gmb_projeto: 2.35,
    lim_meta_gc_min: 97,
    lim_vol_gc_max: 100,
    lim_ms_absorcao_max_pct: 2,
  };

  it("vazios_pct com CP extraído: Gmb 1175/(1180 − 680) = 2,350; Gmm 2,450 → 4,082", () => {
    const r = calcular(FE33_DENSIMETRO_NN, cp);
    expect(r.densidade_campo_umida).toBeCloseTo(2.35, 6);
    expect(r.densidade_campo_seca).toBeCloseTo(2.35, 6);
    expect(r.vazios_pct).toBeCloseTo(4.0816, 3);
  });

  it("CP extraído: gc_pct = Gmb do CP / gmb_projeto (100 %) e status 1", () => {
    const r = calcular(FE33_DENSIMETRO_NN, cp);
    expect(r.gc_pct).toBeCloseTo(100, 6);
    expect(r.gc_status).toBe(1);
  });

  it("cp_absorcao_pct = 100 (SSD − ar)/(SSD − imersa) = 1,0 e status 1", () => {
    const r = calcular(FE33_DENSIMETRO_NN, cp);
    expect(r.cp_absorcao_pct).toBeCloseTo(1.0, 6);
    expect(r.cp_absorcao_status).toBe(1);
  });

  it("absorção acima de 2 % → status 0", () => {
    const r = calcular(FE33_DENSIMETRO_NN, { ...cp, cp_massa_ssd: 1205 });
    expect(r.cp_absorcao_pct as number).toBeGreaterThan(2);
    expect(r.cp_absorcao_status).toBe(0);
  });

  it("no método densímetro (sem massas do CP) a absorção sai null", () => {
    const r = calcular(FE33_DENSIMETRO_NN, {
      metodo_gc: "DENSIMETRO",
      leituras_tabela: leituras(2.3, 2.3, 2.3, 2.3, 2.3),
    });
    expect(r.cp_absorcao_pct).toBeNull();
    expect(r.cp_absorcao_status).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// T-182 / T-187 — estrutura e normas
// ----------------------------------------------------------------------------

describe("FE33 — DNIT 428/2022-ME (T-182) e T-187", () => {
  it("norma_principal cita DNIT 431/2020-ME e DNIT 031/2024-ES", () => {
    expect(FE33_DENSIMETRO_NN.norma_principal).toContain("DNIT 431/2020-ME");
    expect(FE33_DENSIMETRO_NN.norma_principal).toContain("DNIT 031/2024-ES");
  });

  it("vazios_pct não depende de gc_pct (GC é sobre a Gmb de projeto)", () => {
    const f = FE33_DENSIMETRO_NN.formulas.find((x) => x.id === "FE33_vazios_pct");
    expect(f?.formula_expr).not.toContain("gc_pct");
    expect(f?.formula_expr).not.toContain("gc_gmm_pct");
  });

  it("ordem de avaliação do array", () => {
    expect(FE33_DENSIMETRO_NN.formulas.map((f) => f.output)).toEqual([
      "leitura_densidade_umida",
      "densidade_campo_umida",
      "densidade_campo_seca",
      "gc_pct",
      "vazios_pct",
      "gc_status",
      "calibracao_status",
      "cp_absorcao_pct",
      "cp_absorcao_status",
      "desvio_calibracao_pct",
    ]);
  });

  it("leituras_tabela é table_replicates 1 ponto × 5 leituras com prefixo ld", () => {
    const c = FE33_DENSIMETRO_NN.resultado_bruto.find((x) => x.name === "leituras_tabela");
    expect(c?.tipo).toBe("table_replicates");
    expect(c?.required).toBe(true);
    expect(c?.tableConfig).toMatchObject({
      cols: ["ponto"],
      rows: ["l1", "l2", "l3", "l4", "l5"],
      aliasPrefix: "ld",
    });
    expect(
      FE33_DENSIMETRO_NN.resultado_bruto.some((x) => x.name === "leitura_densidade_umida")
    ).toBe(false);
  });

  it("gmb_projeto e offset são obrigatórios; desvio-padrão é opcional", () => {
    const byName = (n: string) =>
      FE33_DENSIMETRO_NN.resultado_bruto.find((x) => x.name === n);
    expect(byName("gmb_projeto")?.required).toBe(true);
    expect(byName("offset_calibracao_gcm3")?.required).toBe(true);
    expect(byName("offset_calibracao_gcm3")?.default).toBe(0);
    expect(byName("desvio_padrao_calibracao_gcm3")?.required).toBe(false);
  });

  it("nenhuma nota ou descrição ainda diz 'Pendente T-187'", () => {
    const textos = [
      FE33_DENSIMETRO_NN.descricao_brief,
      ...FE33_DENSIMETRO_NN.formulas.map((f) => f.nota ?? ""),
    ];
    for (const t of textos) expect(t).not.toContain("Pendente T-187");
  });
});

// ----------------------------------------------------------------------------
// getSpec + FICHA_CATALOG lookup
// ----------------------------------------------------------------------------

describe("FE33 — lookup via getSpec / FICHA_CATALOG", () => {
  it("FICHA_CATALOG tem FE33 registrado", () => {
    expect(FICHA_CATALOG.FE33).toBe(FE33_DENSIMETRO_NN);
  });

  it("getSpec('FE33') retorna a spec", () => {
    expect(getSpec("FE33")).toBe(FE33_DENSIMETRO_NN);
  });

  it("getSpec case-insensitive: 'fe33', 'Fe33' resolvem", () => {
    expect(getSpec("fe33")).toBe(FE33_DENSIMETRO_NN);
    expect(getSpec("Fe33")).toBe(FE33_DENSIMETRO_NN);
  });
});

// ----------------------------------------------------------------------------
// Validações
// ----------------------------------------------------------------------------

describe("FE33 — regras de validação", () => {
  it("validar(spec, valores) retorna lista", () => {
    const result = validar(FE33_DENSIMETRO_NN as FichaSpec, {
      leituras_tabela: { values: { ponto: { l1: 2.3, l2: 2.3, l3: 2.3, l4: 2.3, l5: 2.3 } } },
      leitura_umidade_pct: 0,
    });
    expect(Array.isArray(result)).toBe(true);
  });
});
