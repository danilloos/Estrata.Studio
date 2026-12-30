import { describe, it, expect } from "vitest";
import { z } from "zod";
import {
  CAMADA_FORM_SCHEMA,
  NA_FORM_SCHEMA,
  SONDAGEM_FORM_SCHEMA,
  SPT_FORM_SCHEMA,
} from "@/lib/sondagem/schema";
import { abaDoCampo, comEstadosValidos, estadoDeDetalhe, montarFilha, montarSondagem } from "../form/estado";
import { DETALHE } from "./fixtures";

const semNulos = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

describe("estadoDeDetalhe → payload (modo edição, round-trip)", () => {
  const e = estadoDeDetalhe(DETALHE);

  it("pré-preenche como o técnico digitaria: decimal pt-BR e km em estaca", () => {
    expect(e.prof_final_m).toBe("12,45");
    expect(e.posicao).toMatchObject({ modo: "km", rodovia: "BR-116/BA", km: "56+300", lado: "LD", afastamento_m: "3,5" });
    expect(e.execucao.amostrador_de_mm).toBe("50,8");
    expect(e.cota_boca_m).toBe("250,4");
    expect(e.camadas[0].prof_ate_m).toBe("1,2");
    expect(e.na[0].hora).toBe("08:30");
  });

  it("a sondagem volta ao servidor com os mesmos valores do furo", () => {
    const p = SONDAGEM_FORM_SCHEMA.parse(montarSondagem(e));
    const d = DETALHE.dados;
    expect(p).toMatchObject({
      codigo: "SP-07", tipo: "spt", prof_final_m: 12.45, executora: "GeoBahia", finalidade: "Fundação de OAE",
      data_inicio: "2026-03-10", data_fim: "2026-03-12", prof_programada_m: 15, criterio_paralisacao: "nspt_limite",
      revestimento_diam_mm: 76.2, amostrador_de_mm: 50.8, amostrador_di_mm: 34.9, martelo_kg: 65, queda_cm: 75,
      sistema: "manual", cota_boca_m: 250.4, cota_origem: "levantamento_rn",
      posicao: { modo: "km", rodovia: "BR-116/BA", km: 56.3, lado: "LD", afastamento_m: 3.5 },
    });
    expect(p.laboratorio).toBeUndefined();
    expect(d.laboratorio).toBeNull();
  });

  it("filhas voltam iguais, inclusive colunas que o formulário não mostra (hrb, sucs, umidade, método de avanço)", () => {
    const camadas = z.array(CAMADA_FORM_SCHEMA).parse(montarFilha(e, "camadas"));
    const esperado = DETALHE.camadas.map(({ id: _id, ...c }) => semNulos(c));
    expect(camadas.map((c) => semNulos(c as Record<string, unknown>))).toEqual(esperado);

    const spt = z.array(SPT_FORM_SCHEMA).parse(montarFilha(e, "spt"));
    expect(spt.map((c) => semNulos(c as Record<string, unknown>))).toEqual(
      DETALHE.spt.map(({ id: _id, nspt: _n, ...c }) => semNulos(c))
    );

    const na = z.array(NA_FORM_SCHEMA).parse(montarFilha(e, "na"));
    expect(na).toEqual([{ tipo: "inicial", data: "2026-03-10", hora: "08:30", nao_encontrado: false, prof_na_m: 3.2, prof_furo_m: 4 }]);
  });

  it("cota estimada (mdt/topografia) não volta como informada: fica em branco para o servidor reestimar", () => {
    const est = estadoDeDetalhe({ ...DETALHE, cota_origem: "mdt", dados: { ...DETALHE.dados, cota_origem: "mdt" } });
    expect(est.cota_boca_m).toBe("");
    expect(est.cota_origem).toBe("");
  });

  it("coordenada com km projetado não manda o km como digitado", () => {
    const utm = estadoDeDetalhe({
      ...DETALHE,
      dados: { ...DETALHE.dados, coord_origem: "utm", km_origem: "projetado", utm_e: 485284.0024, utm_n: 8643210.5, utm_fuso: 24, datum: "sirgas2000" },
    });
    expect(utm.posicao).toMatchObject({ modo: "utm", utm_e: "485284,0024", utm_n: "8643210,5", utm_fuso: "24", datum: "sirgas2000", rodovia: "", km: "" });
  });
});

describe("campos de abas/seções escondidas pelo tipo não vão no payload", () => {
  it("equipamento de percussão fica no estado mas sai do payload de pavimento", () => {
    const e = { ...estadoDeDetalhe(DETALHE), tipo: "pavimento" as const };
    const p = montarSondagem(e);
    expect(p.martelo_kg).toBe("");
    expect(e.execucao.martelo_kg).toBe("65");
    expect(montarSondagem({ ...e, tipo: "spt" }).martelo_kg).toBe("65");
  });

  it("função/material do pavimento só vão para pavimento e poço", () => {
    const base = estadoDeDetalhe(DETALHE);
    const e = { ...base, camadas: base.camadas.map((c) => ({ ...c, funcao_pavimento: "base", material_pavimento: "BGS" })) };
    expect(montarFilha(e, "camadas")[0]).toMatchObject({ funcao_pavimento: "", material_pavimento: "" });
    expect(montarFilha({ ...e, tipo: "pavimento" }, "camadas")[0]).toMatchObject({ funcao_pavimento: "base", material_pavimento: "BGS" });
  });
});

describe("testemunho no formulário", () => {
  const ID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const TESTEMUNHO = {
    ...DETALHE,
    codigo: "CP-0007",
    tipo: "testemunho" as const,
    spt: [],
    na: [],
    dados: {
      ...DETALHE.dados, codigo: "CP-0007", tipo: "testemunho",
      pav_pista: "principal", pav_tipo_pista: "dupla", pav_faixa: "faixa_1", pav_sentido: "crescente",
    },
    camadas: [
      {
        ...DETALHE.camadas[0], id: ID_A, sufixo: "A", prof_de_m: 0, prof_ate_m: 0.1, descricao: "CBUQ",
        funcao_pavimento: "revestimento", material_pavimento: "CBUQ faixa C",
        material_pavimento_cod: "concreto_asfaltico", tipo_camada_outro: null, estados_pavimento: ["outro"],
        estado_outro_texto: "marca de ferramenta",
      },
    ],
  };

  it("lê o local da pista do furo gravado e devolve o mesmo local no payload", () => {
    const e = estadoDeDetalhe(TESTEMUNHO);
    expect(e.local).toEqual({ pav_pista: "principal", pav_tipo_pista: "dupla", pav_faixa: "faixa_1", pav_sentido: "crescente" });
    expect(SONDAGEM_FORM_SCHEMA.parse(montarSondagem(e))).toMatchObject({
      pav_pista: "principal", pav_tipo_pista: "dupla", pav_faixa: "faixa_1", pav_sentido: "crescente",
    });
  });

  it("a janela de pavimento também manda o local; os outros tipos não", () => {
    const e = estadoDeDetalhe(TESTEMUNHO);
    expect(montarSondagem({ ...e, tipo: "pavimento" })).toMatchObject({ pav_pista: "principal", pav_faixa: "faixa_1", pav_sentido: "crescente" });
    expect(Object.keys(montarSondagem({ ...e, tipo: "poco_inspecao" })).some((k) => k.startsWith("pav_"))).toBe(false);
  });

  it("tipo sem pavimento não leva material nem estado da camada", () => {
    const linha = montarFilha({ ...estadoDeDetalhe(TESTEMUNHO), tipo: "spt" }, "camadas")[0];
    expect(linha).toMatchObject({ material_pavimento: "", material_pavimento_cod: "", tipo_camada_outro: "" });
    expect("estados_pavimento" in linha).toBe(false);
  });

  it("camadas do testemunho voltam com id e com material por código, tipo e estados (nada se apaga ao salvar)", () => {
    const e = estadoDeDetalhe(TESTEMUNHO);
    expect(e.camadas[0]).toMatchObject({ id: ID_A, sufixo: "A" });
    const linha = z.array(CAMADA_FORM_SCHEMA).parse(montarFilha(e, "camadas"))[0];
    expect(linha).toMatchObject({
      id: ID_A, funcao_pavimento: "revestimento", material_pavimento: "CBUQ faixa C",
      material_pavimento_cod: "concreto_asfaltico", estados_pavimento: ["outro"],
      estado_outro_texto: "marca de ferramenta",
    });
  });

  it("a letra da camada nunca volta como dado a gravar", () => {
    const linha = montarFilha(estadoDeDetalhe(TESTEMUNHO), "camadas")[0];
    expect("sufixo" in linha).toBe(false);
  });

  it("fora do testemunho o id da camada não viaja, mas o material por código também não se perde", () => {
    const e = { ...estadoDeDetalhe(TESTEMUNHO), tipo: "pavimento" as const };
    const linha = montarFilha(e, "camadas")[0];
    expect("id" in linha).toBe(false);
    expect(linha).toMatchObject({ material_pavimento_cod: "concreto_asfaltico" });
  });
});

describe("janela no formulário", () => {
  const JANELA = {
    ...DETALHE,
    tipo: "pavimento" as const,
    spt: [],
    na: [],
    dados: { ...DETALHE.dados, tipo: "pavimento", janela_comprimento_cm: 60, janela_largura_cm: 40, janela_defeitos: ["J", "P"] },
    camadas: [
      {
        ...DETALHE.camadas[0], funcao_pavimento: "revestimento", material_pavimento_cod: "concreto_asfaltico",
        estados_pavimento: ["desagregada", "outro"], estado_outro_texto: "marca de ferramenta", estados_visuais: ["desagregada"],
      },
    ],
  };

  it("tamanho e defeitos gravados voltam para o formulário e para o payload (editar não apaga)", () => {
    const e = estadoDeDetalhe(JANELA);
    expect(e.janela).toEqual({ janela_comprimento_cm: "60", janela_largura_cm: "40", janela_defeitos: ["J", "P"] });
    expect(SONDAGEM_FORM_SCHEMA.parse(montarSondagem(e))).toMatchObject({ janela_comprimento_cm: 60, janela_largura_cm: 40, janela_defeitos: ["J", "P"] });
  });

  it("os outros tipos não mandam dado da janela", () => {
    const e = { ...estadoDeDetalhe(JANELA), tipo: "testemunho" as const };
    expect(Object.keys(montarSondagem(e)).some((k) => k.startsWith("janela_"))).toBe(false);
  });

  it("janela antiga, sem os campos, abre e salva", () => {
    const e = estadoDeDetalhe({ ...JANELA, dados: { ...DETALHE.dados, tipo: "pavimento" } });
    const p = SONDAGEM_FORM_SCHEMA.parse(montarSondagem(e));
    expect(p.janela_comprimento_cm).toBeUndefined();
    expect(p.janela_defeitos).toBeUndefined();
  });

  it("estados da camada são campos do formulário e voltam iguais", () => {
    const e = estadoDeDetalhe(JANELA);
    expect(e.camadas[0]).toMatchObject({ estados_pavimento: ["desagregada", "outro"], estado_outro_texto: "marca de ferramenta", estados_visuais: ["desagregada"] });
    expect(z.array(CAMADA_FORM_SCHEMA).parse(montarFilha(e, "camadas"))[0]).toMatchObject({
      estados_pavimento: ["desagregada", "outro"], estado_outro_texto: "marca de ferramenta", estados_visuais: ["desagregada"],
    });
  });

  it("trocar função, material ou tipo tira o estado que não vale mais", () => {
    const l = estadoDeDetalhe(JANELA).camadas[0];
    expect(comEstadosValidos({ ...l, material_pavimento_cod: "brita_graduada" })).toMatchObject({
      estados_pavimento: ["outro"], estado_outro_texto: "marca de ferramenta", estados_visuais: [],
    });
    expect(comEstadosValidos(l)).toEqual(l);
  });

  it("erro de campo da janela leva para a aba Janela", () => {
    expect(abaDoCampo("janela_defeitos")).toBe("janela");
    expect(abaDoCampo("janela_largura_cm")).toBe("janela");
  });

  it("furo por coordenada: a janela leva o lado gravado; os outros tipos seguem sem lado", () => {
    const porCoordenada = { ...JANELA, dados: { ...JANELA.dados, coord_origem: "latlng", km_origem: "projetado" }, lado: "LE" as const };
    const e = estadoDeDetalhe(porCoordenada);
    expect(e.posicao).toMatchObject({ modo: "latlng", lado: "LE" });
    expect(SONDAGEM_FORM_SCHEMA.parse(montarSondagem(e)).posicao).toMatchObject({ modo: "latlng", lado: "LE" });
    const spt = estadoDeDetalhe({ ...porCoordenada, tipo: "spt" });
    expect(spt.posicao.lado).toBe("");
    expect("lado" in montarSondagem(spt).posicao).toBe(false);
  });
});
