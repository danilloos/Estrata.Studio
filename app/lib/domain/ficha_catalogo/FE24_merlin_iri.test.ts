/**
 * Testes da spec FE24 — Merlin IRI/QI (T-40.NN.5, Wave 2).
 *
 * Segundo caso de uso de `table_log_rows`: cadeia de 5 fórmulas por linha
 * (k→l→d_mm→iri→qi, cada uma dependendo da anterior) misturando campo de
 * linha com atributo de ficha (`fator_correcao`).
 */
import { describe, it, expect } from "vitest";
import { FE24_MERLIN_IRI } from "./FE24_merlin_iri";
import { calcularLinhasLog, getSpec, buildZodSchema } from "./_helpers";
import { FICHA_CATALOG } from "./index";

describe("FE24 — estrutura da spec", () => {
  it("fe_code = 'FE24', familia = 'misturas_asfalticas'", () => {
    expect(FE24_MERLIN_IRI.fe_code).toBe("FE24");
    expect(FE24_MERLIN_IRI.familia).toBe("misturas_asfalticas");
  });

  it("tem 7 atributos (inclui fator_correcao e tipo_obra) + 1 resultado_bruto (table_log_rows)", () => {
    expect(FE24_MERLIN_IRI.atributos).toHaveLength(7);
    expect(FE24_MERLIN_IRI.atributos.some((a) => a.name === "fator_correcao")).toBe(true);
    expect(FE24_MERLIN_IRI.resultado_bruto).toHaveLength(1);
  });

  it("logRowsConfig declara 15 colunas, 6 com formula_expr", () => {
    const config = FE24_MERLIN_IRI.resultado_bruto[0].logRowsConfig;
    expect(config?.colunas).toHaveLength(15);
    const comFormula = config?.colunas.filter((c) => c.formula_expr);
    expect(comFormula).toHaveLength(6);
    expect(comFormula?.map((c) => c.name)).toEqual([
      "k_fracao_ce",
      "l_fracao_cd",
      "d_mm",
      "iri_m_km",
      "iri_status",
      "qi_cont_km",
    ]);
  });

  it("formulas (nível ficha) vazio — cálculo é por linha", () => {
    expect(FE24_MERLIN_IRI.formulas).toHaveLength(0);
  });
});

describe("FE24 — calcularLinhasLog (cadeia de 5 fórmulas, atributo de ficha)", () => {
  const config = FE24_MERLIN_IRI.resultado_bruto[0].logRowsConfig!;
  const atributos = { fator_correcao: 1.2 };

  it("calcula k, l, d_mm, iri, qi em cadeia (ordem de dependência)", () => {
    const linhas = [
      {
        f_totais_leituras_ce: 100,
        g_leituras_consideradas_ce: 80,
        h_colunas_consideradas_centro: 50,
        i_totais_leituras_cd: 100,
        j_leituras_consideradas_cd: 90,
      },
    ];
    const resultado = calcularLinhasLog(config.colunas, atributos, linhas);
    const r = resultado[0];
    expect(r.k_fracao_ce).toBeCloseTo(0.8, 5);
    expect(r.l_fracao_cd).toBeCloseTo(0.9, 5);
    // d_mm = (50 + 0.8 + 0.9) * 5 * 1.2 = 310.2
    expect(r.d_mm).toBeCloseTo(310.2, 5);
    // iri = 0.593 + 0.0471 * 310.2 = 15.20342
    expect(r.iri_m_km).toBeCloseTo(15.20342, 4);
    // qi = 15.20342 * 13 = 197.64446
    expect(r.qi_cont_km).toBeCloseTo(197.64446, 3);
  });

  it("linhas independentes — 2ª linha não herda resultado da 1ª", () => {
    const linhas = [
      {
        f_totais_leituras_ce: 100,
        g_leituras_consideradas_ce: 80,
        h_colunas_consideradas_centro: 50,
        i_totais_leituras_cd: 100,
        j_leituras_consideradas_cd: 90,
      },
      {
        f_totais_leituras_ce: 100,
        g_leituras_consideradas_ce: 100,
        h_colunas_consideradas_centro: 60,
        i_totais_leituras_cd: 100,
        j_leituras_consideradas_cd: 100,
      },
    ];
    const resultado = calcularLinhasLog(config.colunas, atributos, linhas);
    // linha 2: k=1, l=1, d_mm=(60+1+1)*5*1.2=372
    expect(resultado[1].d_mm).toBeCloseTo(372, 5);
    expect(resultado[0].d_mm).toBeCloseTo(310.2, 5);
  });

  it("fator_correcao ausente (atributo de ficha não informado) propaga null em d_mm/iri/qi", () => {
    const linhas = [
      {
        f_totais_leituras_ce: 100,
        g_leituras_consideradas_ce: 80,
        h_colunas_consideradas_centro: 50,
        i_totais_leituras_cd: 100,
        j_leituras_consideradas_cd: 90,
      },
    ];
    const resultado = calcularLinhasLog(config.colunas, {}, linhas);
    expect(resultado[0].k_fracao_ce).toBeCloseTo(0.8, 5); // não depende de fator_correcao
    expect(resultado[0].d_mm).toBeNull();
    expect(resultado[0].iri_m_km).toBeNull();
    expect(resultado[0].qi_cont_km).toBeNull();
  });

  it("divisão por zero (f_totais=0) propaga null em k_fracao_ce e na cadeia", () => {
    const linhas = [
      {
        f_totais_leituras_ce: 0,
        g_leituras_consideradas_ce: 80,
        h_colunas_consideradas_centro: 50,
        i_totais_leituras_cd: 100,
        j_leituras_consideradas_cd: 90,
      },
    ];
    const resultado = calcularLinhasLog(config.colunas, atributos, linhas);
    expect(resultado[0].k_fracao_ce).toBeNull();
    expect(resultado[0].d_mm).toBeNull();
  });
});

describe("FE24 — lookup e schema", () => {
  it("FICHA_CATALOG e getSpec retornam a spec", () => {
    expect(FICHA_CATALOG.FE24).toBe(FE24_MERLIN_IRI);
    expect(getSpec("FE24")).toBe(FE24_MERLIN_IRI);
  });

  it("buildZodSchema aceita array de leituras", () => {
    const schema = buildZodSchema(FE24_MERLIN_IRI);
    const parsed = schema.safeParse({
      leituras: [{ nro_leitura: "1", f_totais_leituras_ce: 100 }],
      fator_correcao: 1.2,
    });
    expect(parsed.success).toBe(true);
  });
});

describe("FE24 — tooltip normativo e sem gate de IRI (T-187)", () => {
  const colunas = FE24_MERLIN_IRI.resultado_bruto[0].logRowsConfig!.colunas;

  it("d_mm, iri_m_km e qi_cont_km têm tooltip curto, além da nota", () => {
    for (const name of ["d_mm", "iri_m_km", "qi_cont_km"]) {
      const col = colunas.find((c) => c.name === name);
      expect(col?.tooltip, name).toBeTruthy();
      expect(col?.tooltip?.length, name).toBeLessThanOrEqual(200);
      expect(col?.nota, name).toBeTruthy();
    }
  });

  it("nota do IRI registra o gate por tipo de obra (S3a.3, reverte o Ruling D6)", () => {
    const iri = colunas.find((c) => c.name === "iri_m_km");
    expect(iri?.nota).toContain("S3a.3");
    expect(iri?.nota).toContain("asfalto 19");
  });
});

describe("FE24 — gate de IRI por tipo de obra (T-227 S3a.3)", () => {
  const config = FE24_MERLIN_IRI.resultado_bruto[0].logRowsConfig!;
  // IRI da linha = 0,593 + 0,0471 * D; D = (H + K + L) * 5 * fator. H=0,K=L=0, fator 1 -> D = 5H.
  const linha = (h: number) => [
    { f_totais_leituras_ce: 100, g_leituras_consideradas_ce: 0, h_colunas_consideradas_centro: h,
      i_totais_leituras_cd: 100, j_leituras_consideradas_cd: 0 },
  ];
  const LIM = { lim_iri_novo_max_m_km: 1.9, lim_iri_restauracao_max_m_km: 2.4 };
  const run = (tipo: string | undefined, h: number, lim: Record<string, number> = LIM) =>
    calcularLinhasLog(config.colunas, { fator_correcao: 1, tipo_obra: tipo, ...lim }, linha(h))[0];

  it("tipo_obra é select com novo e restauração", () => {
    const a = FE24_MERLIN_IRI.atributos.find((x) => x.name === "tipo_obra");
    expect(a?.tipo).toBe("select");
    expect(a?.options?.map((o) => o.value)).toEqual(["novo", "restauracao"]);
  });

  it("IRI 2,1 (H=6,4): pavimento novo reprova (> 1,9), restauração aprova (<= 2,4)", () => {
    const novo = run("novo", 6.4);
    expect(novo.iri_m_km as number).toBeCloseTo(2.1, 1);
    expect(novo.iri_status).toBe(0);
    expect(run("restauracao", 6.4).iri_status).toBe(1);
  });

  it("o limite configurado muda o veredito", () => {
    expect(run("novo", 6.4, { ...LIM, lim_iri_novo_max_m_km: 2.5 }).iri_status).toBe(1);
    expect(run("restauracao", 6.4, { ...LIM, lim_iri_restauracao_max_m_km: 2 }).iri_status).toBe(0);
  });

  it("sem tipo_obra ou sem lim_*, o status sai null", () => {
    expect(run(undefined, 6.4).iri_status).toBeNull();
    expect(run("novo", 6.4, {}).iri_status).toBeNull();
  });
});
