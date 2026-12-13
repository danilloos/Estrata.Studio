import { describe, it, expect } from "vitest";

import {
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_TIPOS,
  LIMITE_VALORES_SCHEMA_BY_TIPO,
  camposFrouxos,
  isLimiteTipo,
  CAMPO_DIRECAO,
  LIMITE_CAMPOS_LABEL,
  LIMITE_TIPO_LABEL,
  LIMITE_TIPO_NORMA,
  LIMITE_PARAMETROS,
} from "../schema";
import { toleranciaTeor, toleranciaTemperatura } from "@/lib/domain/usinagem/regras";
import { avaliarR5 } from "@/lib/ensaio_campo/regras";

/**
 * Fase 4 — limites de aceite: validação "só mais restritivo" (§9 P2),
 * resolução de cascata e wiring nos motores R4/R5.
 */

describe("defaults normativos (§9 P2)", () => {
  it("os 4 limites com os valores do doc (tráfego 46 °C e janela 100 m: DNIT 031/2024-ES §5.4.11 e §7.3.2)", () => {
    expect(LIMITE_NORMATIVO_DEFAULTS.meta_gc).toEqual({ min_percent: 97 });
    expect(LIMITE_NORMATIVO_DEFAULTS.tolerancia_teor).toEqual({
      pp_ate_20_rap: 0.7,
      pp_20_30_rap: 0.4,
      pp_acima_30_rap: 0.3,
    });
    expect(LIMITE_NORMATIVO_DEFAULTS.faixa_temperatura).toEqual({
      aplicacao_tol_c: 5,
      ambiente_min_c: 10,
      trafego_max_c: 46,
      // T-227 S3a.1: camada fina (< 3 cm) exige superfície > 15 °C (DNIT 031/2024-ES §4 c)
      ambiente_min_fino_c: 15,
      espessura_fina_cm: 3,
    });
    expect(LIMITE_NORMATIVO_DEFAULTS.tolerancia_espessura).toEqual({
      tol_percent: 5,
      janela_m: 100,
      tol_media_percent: 5,
    });
  });

  it("isLimiteTipo aceita os 4 e rejeita estranho", () => {
    for (const t of LIMITE_TIPOS) expect(isLimiteTipo(t)).toBe(true);
    expect(isLimiteTipo("meta_asfalto")).toBe(false);
  });

  it("T-91/T-182: os 5 gates do FE20 — Vv 3–5 % em todas as camadas (DNIT 031/2024-ES Tab. 4) e VAM crescendo com o Vv (Tab. 5)", () => {
    expect(LIMITE_NORMATIVO_DEFAULTS.volumetria_vv).toEqual({
      rolamento_min: 3,
      rolamento_max: 5,
      binder_min: 3,
      binder_max: 5,
    });
    expect(LIMITE_NORMATIVO_DEFAULTS.volumetria_rbv).toEqual({ min: 65, max: 75 });
    expect(LIMITE_NORMATIVO_DEFAULTS.volumetria_vam).toEqual({
      tnm_9_5_vv3: 14,
      tnm_9_5_vv4: 15,
      tnm_9_5_vv5: 16,
      tnm_12_5_vv3: 13,
      tnm_12_5_vv4: 14,
      tnm_12_5_vv5: 15,
      tnm_19_vv3: 12,
      tnm_19_vv4: 13,
      tnm_19_vv5: 14,
      tnm_25_vv3: 11,
      tnm_25_vv4: 12,
      tnm_25_vv5: 13,
    });
    expect(LIMITE_NORMATIVO_DEFAULTS.tolerancia_teor_contrato).toEqual({
      tolerancia_pct: 0.3,
      tolerancia_media_pct: 0.3,
    });
    expect(LIMITE_NORMATIVO_DEFAULTS.grau_compactacao).toEqual({
      gc_min_percent: 92,
      gc_max_percent: 100,
    });
  });

  // T-227 S3a.1 (DECISÃO-51 b): a faixa 140–170 °C virou tolerância ± °C sobre o projeto + mínimo de compactação.
  it("T-227 S3a.1: temperatura_mistura = ±5 °C do projeto e 145 °C na compactação", () => {
    expect(LIMITE_NORMATIVO_DEFAULTS.temperatura_mistura).toEqual({
      tol_c: 5,
      compactacao_min_c: 145,
      teto_sem_alvo_c: 177,
    });
  });
});

describe("camposFrouxos — só mais restritivo (regra inegociável)", () => {
  it("meta_gc: valor maior é mais restritivo (ok); menor frouxa", () => {
    expect(camposFrouxos("meta_gc", { min_percent: 98 })).toEqual([]);
    expect(camposFrouxos("meta_gc", { min_percent: 97 })).toEqual([]); // igual ok
    expect(camposFrouxos("meta_gc", { min_percent: 96 })).toEqual(["min_percent"]);
  });

  it("tolerancia_teor: tolerâncias menores apertam; maiores frouxam", () => {
    expect(
      camposFrouxos("tolerancia_teor", {
        pp_ate_20_rap: 0.5,
        pp_20_30_rap: 0.3,
        pp_acima_30_rap: 0.2,
      })
    ).toEqual([]);
    expect(
      camposFrouxos("tolerancia_teor", {
        pp_ate_20_rap: 0.7,
        pp_20_30_rap: 0.5, // > 0.4 → frouxou
        pp_acima_30_rap: 0.3,
      })
    ).toEqual(["pp_20_30_rap"]);
  });

  it("faixa_temperatura: direções mistas (tol menor, ambiente maior, tráfego menor)", () => {
    expect(
      camposFrouxos("faixa_temperatura", {
        aplicacao_tol_c: 4,
        ambiente_min_c: 12,
        trafego_max_c: 45,
      })
    ).toEqual([]);
    expect(
      camposFrouxos("faixa_temperatura", {
        aplicacao_tol_c: 6, // frouxou
        ambiente_min_c: 8, // frouxou (menor que mínima normativa)
        trafego_max_c: 45,
      })
    ).toEqual(["aplicacao_tol_c", "ambiente_min_c"]);
  });

  it("faixa_temperatura: tráfego acima de 46 °C (PA mínimo do CAP 50/70, DNIT 031/2024-ES §5.4.11) frouxa", () => {
    expect(
      camposFrouxos("faixa_temperatura", {
        aplicacao_tol_c: 5,
        ambiente_min_c: 10,
        trafego_max_c: 55,
      })
    ).toEqual(["trafego_max_c"]);
  });

  it("float-safe: 0.3+1e-12 não conta como frouxo", () => {
    expect(
      camposFrouxos("tolerancia_teor", {
        pp_ate_20_rap: 0.7,
        pp_20_30_rap: 0.4,
        pp_acima_30_rap: 0.3 + 1e-12,
      })
    ).toEqual([]);
  });

  it("volumetria_vv: faixa mais estreita aperta; mais larga frouxa", () => {
    expect(
      camposFrouxos("volumetria_vv", {
        rolamento_min: 3.2,
        rolamento_max: 4.8,
        binder_min: 3.5,
        binder_max: 5,
      })
    ).toEqual([]);
    expect(
      camposFrouxos("volumetria_vv", {
        rolamento_min: 2.5, // frouxou (menor que 3)
        rolamento_max: 5.5, // frouxou (maior que 5)
        binder_min: 4,
        binder_max: 6, // frouxou (DNIT 031/2024-ES Tab. 4: 3 a 5 % também no binder)
      })
    ).toEqual(["rolamento_min", "rolamento_max", "binder_max"]);
  });

  it("volumetria_vam: mínimo maior aperta em todos os 12 campos", () => {
    const apertado = Object.fromEntries(
      Object.entries(LIMITE_NORMATIVO_DEFAULTS.volumetria_vam).map(([k, v]) => [k, v + 1])
    );
    expect(camposFrouxos("volumetria_vam", apertado)).toEqual([]);
    expect(
      camposFrouxos("volumetria_vam", { ...apertado, tnm_9_5_vv3: 13 })
    ).toEqual(["tnm_9_5_vv3"]);
  });

  it("T-227 S4.6: tolerância da média não pode ser maior que a individual", () => {
    const MSG = "A tolerância da média não pode ser maior que a individual";
    const teor = LIMITE_VALORES_SCHEMA_BY_TIPO.tolerancia_teor_contrato;
    expect(teor.safeParse({ tolerancia_pct: 0.3, tolerancia_media_pct: 0.2 }).success).toBe(true);
    expect(teor.safeParse({ tolerancia_pct: 0.3, tolerancia_media_pct: 0.3 }).success).toBe(true);
    const rt = teor.safeParse({ tolerancia_pct: 0.2, tolerancia_media_pct: 0.3 });
    expect(rt.success).toBe(false);
    if (!rt.success) {
      expect(rt.error.issues[0].message).toBe(MSG);
      expect(rt.error.issues[0].path).toEqual(["tolerancia_media_pct"]);
    }
    const esp = LIMITE_VALORES_SCHEMA_BY_TIPO.tolerancia_espessura;
    expect(esp.safeParse({ tol_percent: 5, janela_m: 100, tol_media_percent: 5 }).success).toBe(true);
    const re = esp.safeParse({ tol_percent: 3, janela_m: 100, tol_media_percent: 5 });
    expect(re.success).toBe(false);
    if (!re.success) expect(re.error.issues[0].message).toBe(MSG);
  });

  it("tolerancia_teor_contrato: tolerância menor aperta (R7)", () => {
    expect(camposFrouxos("tolerancia_teor_contrato", { tolerancia_pct: 0.2 })).toEqual([]);
    expect(camposFrouxos("tolerancia_teor_contrato", { tolerancia_pct: 0.5 })).toEqual([
      "tolerancia_pct",
    ]);
  });

  it("grau_compactacao: faixa mais estreita aperta (R4)", () => {
    expect(
      camposFrouxos("grau_compactacao", { gc_min_percent: 93, gc_max_percent: 99 })
    ).toEqual([]);
    expect(
      camposFrouxos("grau_compactacao", { gc_min_percent: 90, gc_max_percent: 101 })
    ).toEqual(["gc_min_percent", "gc_max_percent"]);
  });

  it("temperatura_mistura: tolerância menor e piso maior apertam; o inverso frouxa", () => {
    expect(
      camposFrouxos("temperatura_mistura", { tol_c: 3, compactacao_min_c: 150 })
    ).toEqual([]);
    expect(
      camposFrouxos("temperatura_mistura", { tol_c: 8, compactacao_min_c: 140 })
    ).toEqual(["tol_c", "compactacao_min_c"]);
  });
});

describe("wiring nos motores (R4 teor / R5 GC)", () => {
  it("toleranciaTeor com limite apertado bloqueia antes da norma", () => {
    // Δ = 0.18 p.p.: válido na norma (0.3, atenção só a partir de 0.24),
    // BLOQUEADO com config apertada 0.15.
    const naNorma = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.18 });
    expect(naNorma.status).toBe("valido");
    const apertado = toleranciaTeor({
      teorProjeto: 5.0,
      teorAferido: 5.18,
      toleranciaPP: 0.15,
    });
    expect(apertado.status).toBe("bloqueado");
    expect(apertado.calc.vars.find((v) => v.label.includes("Tolerância"))?.value).toContain("0,15");
  });

  it("toleranciaTeor sem injeção mantém comportamento normativo", () => {
    const r = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.5 });
    expect(r.status).toBe("bloqueado"); // Δ=0.5 > 0.3
  });

  it("avaliarR5 com meta configurada mais rígida", () => {
    expect(avaliarR5(97.5, 97).conforme).toBe(true);
    expect(avaliarR5(97.5, 98).conforme).toBe(false); // config 98 aperta
  });

  it("T-105/S3a.4: toleranciaTemperatura com piso de compactação apertado bloqueia antes da norma", () => {
    // Traço sem temperatura de projeto: só o piso decide. 142°C passa no
    // default de norma (140) e bloqueia numa config apertada (145).
    const base = { temperaturaMistura: 142, temperaturaProjeto: null, tolC: 5, tetoSemAlvoC: 177 };
    expect(toleranciaTemperatura({ ...base, compactacaoMinC: 140 }).status).not.toBe("bloqueado");
    expect(toleranciaTemperatura({ ...base, compactacaoMinC: 145 }).status).toBe("bloqueado");
  });
});

describe("dui_rrt (T-182)", () => {
  it("existe no catálogo de tipos com default normativo 70 % (DNIT 031/2024-ES Tab. 4)", () => {
    expect(LIMITE_TIPOS).toContain("dui_rrt");
    expect(LIMITE_NORMATIVO_DEFAULTS.dui_rrt).toEqual({ rrt_min_percent: 70 });
  });
  it("65 % é mais frouxo que a norma → recusado; 75 % (mais restritivo) é aceito", () => {
    expect(camposFrouxos("dui_rrt", { rrt_min_percent: 65 })).toEqual(["rrt_min_percent"]);
    expect(camposFrouxos("dui_rrt", { rrt_min_percent: 75 })).toEqual([]);
  });
  it("schema zod aceita só percentual positivo ≤ 100", () => {
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO.dui_rrt.safeParse({ rrt_min_percent: 70 }).success).toBe(true);
    expect(LIMITE_VALORES_SCHEMA_BY_TIPO.dui_rrt.safeParse({ rrt_min_percent: 120 }).success).toBe(false);
  });
});

describe("isc_expansao (T-187)", () => {
  const D = {
    aterro_corpo_isc_min: 2,
    aterro_corpo_exp_max: 4,
    aterro_camada_final_isc_min: 2,
    aterro_camada_final_exp_max: 2,
    reforco_isc_min: 20,
    reforco_exp_max: 1,
    sub_base_isc_min: 20,
    sub_base_exp_max: 1,
    base_isc_min: 60,
    base_exp_max: 0.5,
  };
  it("existe no catálogo de tipos, com label e norma, e isLimiteTipo o reconhece", () => {
    expect(LIMITE_TIPOS).toContain("isc_expansao");
    expect(isLimiteTipo("isc_expansao")).toBe(true);
    expect(LIMITE_TIPO_LABEL.isc_expansao).toBe("FE02 — ISC mínimo e expansão máxima por camada");
    expect(LIMITE_TIPO_NORMA.isc_expansao).toContain("DNIT 141/2022-ES");
  });
  it("defaults normativos dos 10 campos (DNIT 108/138/139/141)", () => {
    expect(LIMITE_NORMATIVO_DEFAULTS.isc_expansao).toEqual(D);
  });
  it("direções: *_isc_min = min, *_exp_max = max; todo campo tem rótulo", () => {
    for (const c of Object.keys(D)) {
      expect(CAMPO_DIRECAO.isc_expansao[c]).toBe(c.endsWith("_isc_min") ? "min" : "max");
      expect(LIMITE_CAMPOS_LABEL[c]).toBeTruthy();
    }
    expect(LIMITE_CAMPOS_LABEL.base_isc_min).toBe("Base — ISC mín. (%)");
    expect(LIMITE_CAMPOS_LABEL.base_exp_max).toBe("Base — expansão máx. (%)");
  });
  it("camposFrouxos: base ISC 50 afrouxa (flagra), 80 aperta (aceita); expansão maior afrouxa", () => {
    expect(camposFrouxos("isc_expansao", { ...D, base_isc_min: 50 })).toEqual(["base_isc_min"]);
    expect(camposFrouxos("isc_expansao", { ...D, base_isc_min: 80 })).toEqual([]);
    expect(camposFrouxos("isc_expansao", { ...D, base_exp_max: 1 })).toEqual(["base_exp_max"]);
    expect(camposFrouxos("isc_expansao", D)).toEqual([]);
  });
  it("zod: ≥ 0, ISC ≤ 100, expansão ≤ 20", () => {
    const sch = LIMITE_VALORES_SCHEMA_BY_TIPO.isc_expansao;
    expect(sch.safeParse(D).success).toBe(true);
    expect(sch.safeParse({ ...D, base_isc_min: 101 }).success).toBe(false);
    expect(sch.safeParse({ ...D, base_exp_max: 21 }).success).toBe(false);
    expect(sch.safeParse({ ...D, base_exp_max: -1 }).success).toBe(false);
    expect(sch.safeParse({ ...D, base_exp_max: 0 }).success).toBe(true);
  });
});

describe("rt_minima (T-187)", () => {
  it("existe no catálogo, default 0,65 MPa, direção min", () => {
    expect(LIMITE_TIPOS).toContain("rt_minima");
    expect(isLimiteTipo("rt_minima")).toBe(true);
    expect(LIMITE_NORMATIVO_DEFAULTS.rt_minima).toEqual({ rt_min_mpa: 0.65 });
    expect(CAMPO_DIRECAO.rt_minima).toEqual({ rt_min_mpa: "min" });
    expect(LIMITE_TIPO_LABEL.rt_minima).toBeTruthy();
    expect(LIMITE_TIPO_NORMA.rt_minima).toContain("DNIT 031/2024-ES");
    expect(LIMITE_CAMPOS_LABEL.rt_min_mpa).toBeTruthy();
  });
  it("0,60 afrouxa (recusado); 0,80 aperta (aceito)", () => {
    expect(camposFrouxos("rt_minima", { rt_min_mpa: 0.6 })).toEqual(["rt_min_mpa"]);
    expect(camposFrouxos("rt_minima", { rt_min_mpa: 0.8 })).toEqual([]);
  });
  it("zod: ≥ 0 e ≤ 5", () => {
    const sch = LIMITE_VALORES_SCHEMA_BY_TIPO.rt_minima;
    expect(sch.safeParse({ rt_min_mpa: 0.65 }).success).toBe(true);
    expect(sch.safeParse({ rt_min_mpa: 6 }).success).toBe(false);
    expect(sch.safeParse({ rt_min_mpa: -0.1 }).success).toBe(false);
  });
});

describe("pa_ligante_c e remoção de base_projeto (T-187)", () => {
  const FT = { aplicacao_tol_c: 5, ambiente_min_c: 10, trafego_max_c: 46 };
  it("pa_ligante_c fica FORA dos defaults e camposFrouxos o ignora (escolha, não tolerância)", () => {
    expect(LIMITE_NORMATIVO_DEFAULTS.faixa_temperatura).not.toHaveProperty("pa_ligante_c");
    expect(camposFrouxos("faixa_temperatura", { ...FT, pa_ligante_c: 55 })).toEqual([]);
    expect(camposFrouxos("faixa_temperatura", { ...FT, pa_ligante_c: 46 })).toEqual([]);
  });
  it("zod: opcional, 46–90 °C", () => {
    const sch = LIMITE_VALORES_SCHEMA_BY_TIPO.faixa_temperatura;
    expect(sch.safeParse(FT).success).toBe(true);
    expect(sch.safeParse({ ...FT, pa_ligante_c: 60 }).success).toBe(true);
    expect(sch.safeParse({ ...FT, pa_ligante_c: 45 }).success).toBe(false);
    expect(sch.safeParse({ ...FT, pa_ligante_c: 91 }).success).toBe(false);
  });
  it("rótulo de pa_ligante_c", () => {
    expect(LIMITE_CAMPOS_LABEL.pa_ligante_c).toBe("PA do ligante aplicado (°C) — substitui o tráfego máx.");
  });
  it("base_projeto saiu: sem rótulo e fora do schema de grau_compactacao", () => {
    expect(LIMITE_CAMPOS_LABEL).not.toHaveProperty("base_projeto");
    const r = LIMITE_VALORES_SCHEMA_BY_TIPO.grau_compactacao.safeParse({
      gc_min_percent: 92,
      gc_max_percent: 100,
      base_projeto: 1,
    });
    expect(r.success && "base_projeto" in r.data).toBe(false);
  });
});

describe("T-227 S1.4: camposFrouxos com referência explícita", () => {
  it("compara contra a referência dada, não contra a norma", () => {
    expect(camposFrouxos("meta_gc", { min_percent: 97 }, { min_percent: 98 })).toEqual(["min_percent"]);
    expect(camposFrouxos("meta_gc", { min_percent: 95 }, { min_percent: 90 })).toEqual([]);
  });
});

describe("faixa_trabalho (T-227 S3a.7, DECISÃO-55)", () => {
  const PENEIRAS = ["1", "3_4", "1_2", "3_8", "1_4", "4", "8", "16", "30", "50", "100", "200"];
  const DEFAULT = { "1": 7, "3_4": 7, "1_2": 7, "3_8": 7, "1_4": 7, "4": 5, "8": 5, "16": 5, "30": 5, "50": 4, "100": 3, "200": 2 };

  it("12 campos tol_<peneira>, default = Tab. 3 da DNIT 031/2024-ES, direção max", () => {
    expect(isLimiteTipo("faixa_trabalho")).toBe(true);
    const d = LIMITE_NORMATIVO_DEFAULTS.faixa_trabalho;
    expect(Object.keys(d)).toEqual(PENEIRAS.map((p) => `tol_${p}`));
    for (const p of PENEIRAS) {
      expect(d[`tol_${p}`]).toBe(DEFAULT[p as keyof typeof DEFAULT]);
      expect(CAMPO_DIRECAO.faixa_trabalho[`tol_${p}`]).toBe("max");
      expect(LIMITE_CAMPOS_LABEL[`tol_${p}`]).toBeTruthy();
    }
    expect(LIMITE_TIPO_LABEL.faixa_trabalho).toBeTruthy();
    expect(LIMITE_TIPO_NORMA.faixa_trabalho).toContain("031/2024");
  });

  it("zod aceita o default e recusa valor não positivo", () => {
    const z = LIMITE_VALORES_SCHEMA_BY_TIPO.faixa_trabalho;
    expect(z.safeParse(LIMITE_NORMATIVO_DEFAULTS.faixa_trabalho).success).toBe(true);
    expect(z.safeParse({ ...LIMITE_NORMATIVO_DEFAULTS.faixa_trabalho, tol_4: 0 }).success).toBe(false);
    expect(z.safeParse({ ...LIMITE_NORMATIVO_DEFAULTS.faixa_trabalho, tol_4: -1 }).success).toBe(false);
  });

  it("LIMITE_PARAMETROS: 12 parâmetros da FE20 com lim_gr_ft_tol_<peneira>", () => {
    const ps = LIMITE_PARAMETROS.filter((p) => p.tipo === "faixa_trabalho");
    expect(ps.map((p) => p.lim)).toEqual(PENEIRAS.map((x) => `lim_gr_ft_tol_${x}`));
    for (const p of ps) {
      expect(p).toMatchObject({
        fe_code: "FE20",
        ensaio: "Faixa de trabalho granulométrica",
        norma: "DNIT 031/2024-ES Tab. 3",
        unidade: "pp",
        tipo_criterio: "alvo_abs",
      });
    }
  });
});
