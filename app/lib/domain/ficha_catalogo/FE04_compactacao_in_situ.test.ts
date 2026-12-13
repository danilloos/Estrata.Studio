/**
 * Testes da FE04 — Controle de compactação por frasco de areia (T-227 S3b.2).
 * Spec: SPECS-Pavicycle.studio.md §FE04-Compactacao §2; CONTRACT DECISÃO-57.
 */
import { describe, it, expect } from "vitest";
import { FE04_COMPACTACAO_IN_SITU, FE04_CAMADAS, FE04_CAMADA_ROTULO } from "./FE04_compactacao_in_situ";
import { LIMITE_PARAMETROS } from "@/lib/limite_aceite/schema";
import { calcular, calcularLinhasLog, getSpec, mesclarValoresCalculo } from "./_helpers";
import { FICHA_CATALOG } from "./index";

const config = FE04_COMPACTACAO_IN_SITU.resultado_bruto[0].logRowsConfig!;

const LIMS: Record<string, number> = Object.fromEntries(
  FE04_CAMADAS.flatMap((c) => [
    [`lim_gc_solo_${c}_min_pct`, 100],
    [`lim_umid_comp_${c}_abaixo_pp`, 2],
    [`lim_umid_comp_${c}_acima_pp`, 2],
  ])
);

const ATRIBUTOS = {
  camada: "base",
  dens_seca_max_ref: 1.95,
  umidade_otima_ref: 9,
  dens_areia_g_cm3: 1.5,
  massa_areia_funil_g: 1500,
};

// Furo conhecido (conta da SPECS §FE04 §2):
//   areia no furo = 6000 − 3000 − 1500 (funil) = 1500 g
//   volume        = 1500 / 1,5            = 1000 cm³
//   dens. úmida   = 2200 / 1000           = 2,2 g/cm³
//   dens. seca    = 2,2 / (1 + 10/100)    = 2,0 g/cm³
//   GC            = 2,0 / 1,95 × 100      = 102,564 %
//   Δw            = 10 − 9                = 1 pp
const FURO_OK = { estaca: "10+00", frasco_antes_g: 6000, frasco_depois_g: 3000, solo_umido_g: 2200, umidade_pct: 10 };

function furo(atrib: Record<string, unknown>, linha: Record<string, unknown>, lims = LIMS) {
  return calcularLinhasLog(config.colunas, atrib, [linha], lims)[0];
}

describe("FE04 — registro", () => {
  it("fe_code FE04, família solos_agregados, no catálogo e em getSpec", () => {
    expect(FE04_COMPACTACAO_IN_SITU.fe_code).toBe("FE04");
    expect(FE04_COMPACTACAO_IN_SITU.familia).toBe("solos_agregados");
    expect(FE04_COMPACTACAO_IN_SITU.norma_principal).toContain("DNIT 458/2025-ME");
    expect(FICHA_CATALOG.FE04).toBe(FE04_COMPACTACAO_IN_SITU);
    expect(getSpec("fe04")?.fe_code).toBe("FE04");
  });

  it("atributos da DECISÃO-57 e camada com as 5 opções", () => {
    const nomes = FE04_COMPACTACAO_IN_SITU.atributos.map((a) => a.name);
    expect(nomes).toEqual(expect.arrayContaining(["camada", "fe02_ref_id", "dens_seca_max_ref", "umidade_otima_ref"]));
    const camada = FE04_COMPACTACAO_IN_SITU.atributos.find((a) => a.name === "camada")!;
    expect(camada.options?.map((o) => o.value)).toEqual([...FE04_CAMADAS]);
  });

  it("furos: table_log_rows com até 10 linhas e as colunas calculadas", () => {
    const campo = FE04_COMPACTACAO_IN_SITU.resultado_bruto[0];
    expect(campo.name).toBe("furos");
    expect(campo.tipo).toBe("table_log_rows");
    expect(config.maxLinhas).toBe(10);
    expect(config.colunas.filter((c) => c.formula_expr).map((c) => c.name)).toEqual([
      "volume_furo", "dens_umida", "dens_seca", "gc_pct", "delta_w_pp", "furo_status",
    ]);
  });
});

describe("FE04 — rótulos das camadas (fonte única)", () => {
  it("a ficha e a tela de limites usam o mesmo rótulo", () => {
    const camada = FE04_COMPACTACAO_IN_SITU.atributos.find((a) => a.name === "camada")!;
    for (const c of FE04_CAMADAS) {
      expect(camada.options?.find((o) => o.value === c)?.label).toBe(FE04_CAMADA_ROTULO[c]);
      const p = LIMITE_PARAMETROS.find((x) => x.tipo === "gc_solo" && x.campo === `${c}_min_pct`);
      expect(p?.ensaio).toBe(`GC — ${FE04_CAMADA_ROTULO[c]}`);
    }
    expect(FE04_CAMADA_ROTULO.corpo_aterro).toBe("Corpo de aterro");
  });
});

describe("FE04 — resumo na grade", () => {
  it("outputs_principais = total, aprovados e status (saídas de fórmula)", () => {
    expect(FE04_COMPACTACAO_IN_SITU.outputs_principais).toEqual([
      "fe04_furos_total",
      "fe04_furos_aprovados",
      "fe04_status",
    ]);
    const saidas = FE04_COMPACTACAO_IN_SITU.formulas.map((f) => f.output);
    for (const o of FE04_COMPACTACAO_IN_SITU.outputs_principais ?? []) expect(saidas).toContain(o);
  });
});

describe("FE04 — cálculo por furo", () => {
  it("volume, densidades, GC e Δw do furo conhecido", () => {
    const r = furo(ATRIBUTOS, FURO_OK);
    expect(r.volume_furo as number).toBeCloseTo(1000, 6);
    expect(r.dens_umida as number).toBeCloseTo(2.2, 6);
    expect(r.dens_seca as number).toBeCloseTo(2.0, 6);
    expect(r.gc_pct as number).toBeCloseTo(102.564, 2);
    expect(r.delta_w_pp as number).toBeCloseTo(1, 6);
    expect(r.furo_status).toBe(1);
  });

  it("sem dado essencial o status sai null, nunca 1", () => {
    expect(furo(ATRIBUTOS, { ...FURO_OK, umidade_pct: null }).furo_status).toBeNull();
    expect(furo({ ...ATRIBUTOS, dens_seca_max_ref: null }, FURO_OK).furo_status).toBeNull();
    expect(furo({ ...ATRIBUTOS, camada: null }, FURO_OK).furo_status).toBeNull();
    expect(furo(ATRIBUTOS, FURO_OK, {}).furo_status).toBeNull();
  });

  it("umidade fora da faixa reprova (acima e abaixo, folga em módulo)", () => {
    expect(furo(ATRIBUTOS, { ...FURO_OK, umidade_pct: 11.5 }).furo_status).toBe(0); // Δw +2,5 > 2
    // dens_seca = 2,2/1,065 = 2,0657 → GC ok; Δw = 6,5 − 9 = −2,5 < −2
    expect(furo(ATRIBUTOS, { ...FURO_OK, umidade_pct: 6.5 }).furo_status).toBe(0);
    expect(furo(ATRIBUTOS, { ...FURO_OK, umidade_pct: 7.5 }).furo_status).toBe(1); // Δw −1,5
  });

  it("GC abaixo do mínimo reprova", () => {
    // dens_seca 2,0 / ref 2,1 = 95,2 %
    expect(furo({ ...ATRIBUTOS, dens_seca_max_ref: 2.1 }, FURO_OK).furo_status).toBe(0);
  });

  it("trocar a camada troca o limite usado", () => {
    const lims = { ...LIMS, lim_gc_solo_camada_final_min_pct: 105, lim_gc_solo_base_min_pct: 100 };
    expect(furo({ ...ATRIBUTOS, camada: "base" }, FURO_OK, lims).furo_status).toBe(1); // 102,6 ≥ 100
    expect(furo({ ...ATRIBUTOS, camada: "camada_final" }, FURO_OK, lims).furo_status).toBe(0); // 102,6 < 105
    const folga = { ...LIMS, lim_umid_comp_sub_base_acima_pp: 0.5 };
    expect(furo({ ...ATRIBUTOS, camada: "sub_base" }, FURO_OK, folga).furo_status).toBe(0); // Δw +1 > 0,5
    expect(furo({ ...ATRIBUTOS, camada: "base" }, FURO_OK, folga).furo_status).toBe(1);
  });
});

describe("FE04 — status da ficha", () => {
  const furosBase = (extra: Record<string, unknown>[]) =>
    calcularLinhasLog(config.colunas, ATRIBUTOS, [FURO_OK, ...extra], LIMS);
  const valores = (furos: Record<string, unknown>[]) =>
    mesclarValoresCalculo(FE04_COMPACTACAO_IN_SITU, ATRIBUTOS, { furos }, LIMS);

  it("todos os furos aprovados: fe04_status 1", () => {
    const r = calcular(FE04_COMPACTACAO_IN_SITU, valores(furosBase([{ ...FURO_OK, estaca: "11+00" }])));
    expect(r.fe04_furos_total).toBe(2);
    expect(r.fe04_furos_aprovados).toBe(2);
    expect(r.fe04_status).toBe(1);
  });

  it("um furo reprovado: fe04_status 0", () => {
    const r = calcular(FE04_COMPACTACAO_IN_SITU, valores(furosBase([{ ...FURO_OK, umidade_pct: 12 }])));
    expect(r.fe04_furos_total).toBe(2);
    expect(r.fe04_furos_aprovados).toBe(1);
    expect(r.fe04_status).toBe(0);
  });

  it("furo incompleto: status da ficha null; sem furos: null", () => {
    const r = calcular(FE04_COMPACTACAO_IN_SITU, valores(furosBase([{ estaca: "12+00" }])));
    expect(r.fe04_status).toBeNull();
    expect(calcular(FE04_COMPACTACAO_IN_SITU, valores([])).fe04_status).toBeNull();
  });

  it("linha sem nenhum dado nao conta como furo (DECISAO-58)", () => {
    const vazia = { estaca: "", lado: null, umidade_pct: undefined };
    const r = calcular(FE04_COMPACTACAO_IN_SITU, valores(furosBase([vazia, {}])));
    expect(r.fe04_furos_total).toBe(1);
    expect(r.fe04_furos_aprovados).toBe(1);
    expect(r.fe04_status).toBe(1);
  });

  it("linha com dado parcial continua contando e deixa o status vazio", () => {
    const r = calcular(FE04_COMPACTACAO_IN_SITU, valores(furosBase([{ umidade_pct: 10 }])));
    expect(r.fe04_furos_total).toBe(2);
    expect(r.fe04_status).toBeNull();
  });

  it("linhas 1 e 3 preenchidas e 2 vazia: total 2, status 1 quando ambas aprovam (S3b.4b)", () => {
    const r = calcular(
      FE04_COMPACTACAO_IN_SITU,
      valores([FURO_OK, {}, { ...FURO_OK, estaca: "12+00" }])
    );
    expect(r.fe04_furos_total).toBe(2);
    expect(r.fe04_furos_aprovados).toBe(2);
    expect(r.fe04_status).toBe(1);
  });

  it("recalcula o status com o limite novo mesmo com status gravado velho", () => {
    const gravados = furosBase([]); // status 1 gravado com GC mín. 100
    const lims = { ...LIMS, lim_gc_solo_base_min_pct: 110 };
    const r = calcular(
      FE04_COMPACTACAO_IN_SITU,
      mesclarValoresCalculo(FE04_COMPACTACAO_IN_SITU, ATRIBUTOS, { furos: gravados }, lims)
    );
    expect(r.fe04_status).toBe(0);
  });
});
