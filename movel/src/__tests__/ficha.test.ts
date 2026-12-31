import { describe, expect, it } from "vitest";
import type { ObraPacote } from "@/lib/campo/acesso";
import { avisosDaFicha, comEnsaioDeCompactacao, comTraco, lembrar, novaFicha, novoPonto, paraFicha, resultadoDaLinha, resultadoDoPonto, resumoDaFicha, temperatura, type FormFicha } from "../ficha";

const G = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const HORA = new Date("2026-12-30T17:05:00.000Z");
const obra: ObraPacote = {
  id: G(2),
  nome: "Obra de exemplo A",
  concessaoId: G(3),
  ensaios: ["FE04", "FE33", "FE21", "FE38"],
  limites: {
    FE04: { lim_gc_solo_base_min_pct: 100, lim_umid_comp_base_abaixo_pp: 2, lim_umid_comp_base_acima_pp: 2 },
    FE33: { lim_meta_gc_min: 97, lim_vol_gc_max: 100, lim_calib_densimetro_max_gcm3: 0.04 },
    FE21: {
      lim_temp_mistura_tol_c: 5,
      lim_temp_mistura_min_c: 145,
      lim_temp_superficie_min_c: 10,
      lim_temp_superficie_min_fino_c: 15,
      lim_temp_superficie_espessura_fina_cm: 3,
    },
    FE38: { lim_tex_hs_min_mm: 0.6, lim_tex_hs_max_mm: 1.2, lim_tex_hs_abs_min_mm: 0.4, lim_tex_vrd_min: 47 },
  },
  tracos: [
    { id: G(4), rotulo: "Traço 1", temperaturaAlvo: 160, gmm: 2.535 },
    { id: G(5), rotulo: "Traço 2", temperaturaAlvo: null, gmm: null },
  ],
  fe02: [{ id: G(6), codigo: "Ficha 1", densSecaMax: 1.95, umidadeOtima: 9 }],
};
const nova = (fe: FormFicha["fe"], lembrado = {}) => novaFicha(G(1), obra, fe, HORA, lembrado);
const linha = (id: number, valores: Record<string, string>) => ({ id: G(id), valores });

/** Furo da conta conhecida: volume 1000 cm³, seca 2,000, compactação 102,6 %, umidade 1 ponto acima. */
const FURO = { estaca: "10+00", frasco_antes_g: "6.000,0", frasco_depois_g: "3000", solo_umido_g: "2200", umidade_pct: "10" };
const frasco = (furo: Record<string, string> = FURO): FormFicha => ({
  ...nova("FE04"),
  atributos: { camada: "base", dens_areia_g_cm3: "1,5", massa_areia_funil_g: "1500", dens_seca_max_ref: "1,95", umidade_otima_ref: "9" },
  linhas: [linha(10, furo)],
});
const densimetro = (): FormFicha => ({
  ...nova("FE33"),
  equipamentoId: G(7),
  atributos: { tipo_mistura: "CBUQ", estaca_referencia: "122+10", equipamento_id: "EQ-000001", calibracao_data: "01/12/2026" },
  valores: {
    l1: "2,358", l2: "2,361", l3: "2,349", l4: "2,366", l5: "2,356", leitura_umidade_pct: "0", offset_calibracao_gcm3: "0,012",
    desvio_padrao_calibracao_gcm3: "0,020", gmb_projeto: "2,430", densidade_maxima_teorica_gmm: "2,535", massa_calibracao: "2,2", leitura_calibracao_diaria: "2,21",
  },
});
const erros = (f: FormFicha) => {
  const p = paraFicha(f, "Fulano");
  return p.ok ? {} : p.erros;
};

describe("frasco de areia", () => {
  it("calcula o furo como o sistema calcula e diz por que reprovou", () => {
    expect(resultadoDaLinha(frasco(), 0, obra)).toEqual({
      texto: "Aprovado",
      ruim: false,
      dados: [
        ["Volume do furo", "1000 cm³"],
        ["Densidade úmida", "2,200 g/cm³"],
        ["Densidade seca", "2,000 g/cm³"],
        ["Grau de compactação", "102,6 %"],
        ["Desvio da umidade", "+1,0 p.p."],
      ],
    });
    expect(resultadoDaLinha(frasco({ ...FURO, solo_umido_g: "2000" }), 0, obra)).toMatchObject({ texto: "Reprovado: compactação abaixo de 100 %", ruim: true });
    expect(resultadoDaLinha(frasco({ ...FURO, solo_umido_g: "2400", umidade_pct: "12" }), 0, obra)).toMatchObject({ texto: "Reprovado: umidade fora do limite", ruim: true });
  });

  it("sem umidade a ficha sai assim mesmo; sem as massas, não", () => {
    const { umidade_pct: _, ...semUmidade } = FURO;
    expect(resultadoDaLinha(frasco(semUmidade), 0, obra).texto).toBe("Falta a umidade");
    expect(paraFicha(frasco(semUmidade), "Fulano").ok).toBe(true);
    expect(erros(frasco({ estaca: "10+00", umidade_pct: "10" }))).toHaveProperty("linhas.0.frasco_antes_g");
    expect(resultadoDaLinha(frasco({ estaca: "10+00" }), 0, obra).texto).toBe("Preencha as massas do furo");
    expect(erros({ ...frasco(), linhas: [] })).toHaveProperty("linhas");
  });

  it("massas que dão volume zero ou negativo não saem do celular", () => {
    expect(erros(frasco({ ...FURO, frasco_depois_g: "5000" }))).toHaveProperty("linhas.0.frasco_depois_g");
  });

  it("camada sem limite no sistema não vira aprovado", () => {
    const f = frasco();
    expect(resultadoDaLinha({ ...f, atributos: { ...f.atributos, camada: "sub_base" } }, 0, obra)).toMatchObject({ texto: "Limite não cadastrado", ruim: false });
  });

  it("vai com o texto virado em número, o código do celular e quem fez; nunca com o que o celular calculou", () => {
    const p = paraFicha(frasco(), "Fulano");
    expect(p).toEqual({
      ok: true,
      op: {
        kind: "ficha_dados", fichaId: G(1), registradoEm: HORA.toISOString(), codigoProvisorio: "F-222222", obraId: G(2), feCode: "FE04",
        projetoDosagemId: undefined, equipamentoId: undefined,
        atributos: { executor: "Fulano", camada: "base", dens_areia_g_cm3: 1.5, massa_areia_funil_g: 1500, dens_seca_max_ref: 1.95, umidade_otima_ref: 9 },
        resultadoBruto: { furos: [{ estaca: "10+00", frasco_antes_g: 6000, frasco_depois_g: 3000, solo_umido_g: 2200, umidade_pct: 10 }] },
      },
    });
  });

  it("letra no lugar de número e valor impossível são apontados no campo", () => {
    expect(erros(frasco({ ...FURO, solo_umido_g: "dois" }))["linhas.0.solo_umido_g"]).toBe("Furo 1: confira o número de solo úmido do furo (g).");
    // `toHaveProperty` com texto leria os pontos como caminho: a chave vai em lista.
    expect(erros(frasco({ ...FURO, umidade_pct: "2000" }))).toHaveProperty(["linhas.0.umidade_pct"]);
    // Umidade acima de 100 % existe em solo: avisa e deixa sair, como no site.
    expect(erros(frasco({ ...FURO, umidade_pct: "900" }))).toEqual({});
    expect(avisosDaFicha(frasco({ ...FURO, umidade_pct: "900" }))).toHaveProperty(["linhas.0.umidade_pct"]);
    expect(avisosDaFicha(frasco())).toEqual({});
  });

  it("o ensaio de compactação escolhido troca os dois valores juntos; digitar solta a ligação", () => {
    const f = comEnsaioDeCompactacao(nova("FE04"), G(6), obra);
    expect(f.atributos).toMatchObject({ fe02_ref_id: G(6), dens_seca_max_ref: "1,95", umidade_otima_ref: "9" });
    expect(comEnsaioDeCompactacao(f, "", obra).atributos).toMatchObject({ fe02_ref_id: "", dens_seca_max_ref: "1,95" });
  });
});

describe("densímetro", () => {
  it("dá o resultado do ponto e respeita os limites da obra", () => {
    const r = resultadoDoPonto(densimetro(), obra);
    expect(r).toMatchObject({ texto: "Aprovado: entre 97 e 100 %", ruim: false });
    expect(r.dados.slice(0, 2)).toEqual([["Média das leituras", "2,358 g/cm³"], ["Densidade de campo", "2,377"]]);
    const com = (valores: Record<string, string>) => resultadoDoPonto({ ...densimetro(), valores: { ...densimetro().valores, ...valores } }, obra);
    expect(com({ gmb_projeto: "2,600" })).toMatchObject({ texto: "Reprovado: fora de 97 a 100 %", ruim: true });
    expect(com({ desvio_padrao_calibracao_gcm3: "0,05" })).toMatchObject({ texto: "Calibração fora do limite", ruim: true });
    expect(com({ l5: "" })).toMatchObject({ texto: "Preencha as cinco leituras", dados: [] });
    expect(com({ gmb_projeto: "" }).texto).toBe("Falta a densidade de projeto");
  });

  it("leva as cinco leituras no formato do sistema e a data em ordem de computador", () => {
    const p = paraFicha(densimetro(), "Fulano");
    expect(p.ok && p.op).toMatchObject({
      equipamentoId: G(7),
      atributos: { calibracao_data: "2026-12-01", metodo_gc: "DENSIMETRO", equipamento_id: "EQ-000001" },
      resultadoBruto: { leituras_tabela: { values: { ponto: { l1: 2.358, l5: 2.356 } } }, gmb_projeto: 2.43 },
    });
    expect(p.ok && p.op).not.toHaveProperty("resultadoBruto.l1");
  });

  it("recusa casa decimal demais, data que não existe e campo vazio", () => {
    const f = densimetro();
    const e = erros({ ...f, atributos: { ...f.atributos, calibracao_data: "31/02/2026" }, valores: { ...f.valores, gmb_projeto: "2,4301", l3: "" }, equipamentoId: "" });
    expect(Object.keys(e).sort()).toEqual(["atributos.calibracao_data", "equipamentoId", "valores.gmb_projeto", "valores.l3"]);
  });

  it("trocar o traço limpa a calibração do traço antigo e traz a densidade máxima do novo", () => {
    const f = comTraco(densimetro(), G(4), obra);
    expect(f).toMatchObject({ projetoDosagemId: G(4), tracoNome: "Traço 1" });
    expect(f.valores).toMatchObject({ densidade_maxima_teorica_gmm: "2,535", gmb_projeto: "", offset_calibracao_gcm3: "", l1: "2,358", massa_calibracao: "2,2" });
    expect(f.atributos.calibracao_data).toBe("");
  });

  it("novo ponto repete tudo, menos a estaca, as leituras e a umidade", () => {
    const n = novoPonto(densimetro(), G(20), HORA);
    expect(n).toMatchObject({ id: G(20), equipamentoId: G(7) });
    expect(n.valores).toMatchObject({ gmb_projeto: "2,430", leitura_calibracao_diaria: "2,21", leitura_umidade_pct: "0" });
    expect(n.valores.l1).toBeUndefined();
    expect(n.atributos.estaca_referencia).toBeUndefined();
  });

  it("no dia seguinte lembra equipamento e calibração, e pede a leitura do dia", () => {
    const lembrado = lembrar({}, comTraco(densimetro(), G(5), obra));
    expect(lembrado.obraId).toBe(G(2));
    const n = nova("FE33", lembrado);
    expect(n).toMatchObject({ equipamentoId: G(7), projetoDosagemId: G(5), tracoNome: "Traço 2" });
    expect(n.valores.massa_calibracao).toBe("2,2");
    expect(n.valores.leitura_calibracao_diaria).toBeUndefined();
    expect(n.valores.l1).toBeUndefined();
    // O traço saiu do cadastro: o que dependia dele não volta.
    const semTraco = novaFicha(G(1), { ...obra, tracos: [] }, "FE33", HORA, lembrar({}, { ...densimetro(), projetoDosagemId: G(5) }));
    expect(semTraco.projetoDosagemId).toBe("");
    expect(semTraco.valores.gmb_projeto).toBeUndefined();
  });
});

describe("execução do asfalto", () => {
  const caminhao = (v: Record<string, string>): FormFicha => ({
    ...comTraco(nova("FE21"), G(4), obra),
    linhas: [linha(30, { caminhao_placa: "AAA0A01", ...v })],
  });
  it("a temperatura vem do traço e cada campo diz o seu limite", () => {
    const t = (v: Record<string, string>, campo: Parameters<typeof temperatura>[2]) => temperatura(caminhao(v), 0, campo, obra);
    expect(caminhao({}).atributos.temp_projeto_c).toBe("160");
    expect(t({}, "temp_caminhao")).toEqual({ texto: "Limite: 155 a 165 °C", ruim: false });
    expect(t({ temp_caminhao: "161" }, "temp_caminhao")).toEqual({ texto: "Dentro do limite de 155 a 165 °C", ruim: false });
    expect(t({ temp_acabadora: "152" }, "temp_acabadora")).toEqual({ texto: "Fora do limite de 155 a 165 °C", ruim: true });
    expect(t({ temp_rolagem_final: "80" }, "temp_rolagem_final")).toEqual({ texto: "Só registro, sem limite", ruim: false });
    expect(t({ temp_superficie_pista: "10" }, "temp_superficie_pista")).toEqual({ texto: "Fora do limite: precisa ser maior que 10 °C", ruim: true });
    const fina = caminhao({ temp_superficie_pista: "12" });
    expect(temperatura({ ...fina, atributos: { ...fina.atributos, espessura_camada_cm: "2,5" } }, 0, "temp_superficie_pista", obra).ruim).toBe(true);
    expect(temperatura({ ...fina, atributos: {} }, 0, "temp_caminhao", obra)).toEqual({ texto: "Falta a temperatura de projeto", ruim: false });
  });
  it("a lista mostra o próximo dado que falta de cada caminhão", () => {
    expect(resultadoDaLinha(caminhao({}), 0, obra).texto).toBe("Falta a chegada");
    const cheio = { hora_chegada: "08:42", temp_caminhao: "161", hora_descarga: "08:50", temp_acabadora: "158", temp_rolagem_inicial: "156" };
    expect(resultadoDaLinha(caminhao(cheio), 0, obra).texto).toBe("Falta a rolagem final");
    const fim = { ...cheio, temp_rolagem_final: "90", hora_final: "09:20" };
    expect(resultadoDaLinha(caminhao(fim), 0, obra)).toMatchObject({ texto: "Completo", ruim: false });
    expect(resultadoDaLinha(caminhao({ ...fim, temp_acabadora: "140" }), 0, obra)).toMatchObject({ texto: "Completo, com temperatura fora do limite", ruim: true });
  });
  it("exige rodovia, pista, camada, temperatura e a placa; não manda o executor, que esta ficha não tem", () => {
    expect(Object.keys(erros({ ...nova("FE21"), linhas: [linha(30, {})] })).sort()).toEqual([
      "atributos.camada", "atributos.pista", "atributos.rodovia", "atributos.temp_projeto_c", "linhas.0.caminhao_placa",
    ]);
    const p = paraFicha({ ...caminhao({ hora_chegada: "08:42", peso_toneladas: "27,4" }), atributos: { rodovia: "BR-000/BA", pista: "Norte", camada: "Capa", temp_projeto_c: "160" } }, "Fulano");
    expect(p.ok && p.op).toMatchObject({ projetoDosagemId: G(4), resultadoBruto: { registros: [{ caminhao_placa: "AAA0A01", hora_chegada: "08:42", peso_toneladas: 27.4 }] } });
    expect(p.ok && p.op).not.toHaveProperty("atributos.executor");
  });
});

describe("textura", () => {
  const ponto = (v: Record<string, string>): FormFicha => ({ ...nova("FE38"), linhas: [linha(40, { ponto: "120+00", ...v })] });
  const mancha = (d: string) => ({ d1: d, d2: d, d3: d, d4: d });
  const pendulo = (p: string) => ({ p1: p, p2: p, p3: p, p4: p, p5: p });
  it("aceita a mancha, o pêndulo ou os dois, inteiros", () => {
    expect(resultadoDaLinha(ponto({}), 0, obra).texto).toBe("Preencha a mancha ou o pêndulo");
    expect(resultadoDaLinha(ponto(mancha("200")), 0, obra)).toMatchObject({ texto: "Aprovado", dados: [["Diâmetro médio", "200,0 mm"], ["Altura da mancha (HS)", "0,80 mm"]] });
    expect(resultadoDaLinha(ponto(mancha("150")), 0, obra)).toMatchObject({ texto: "Reprovado: mancha fora de 0,6 a 1,2 mm", ruim: true });
    expect(resultadoDaLinha(ponto({ ...mancha("150"), ...pendulo("40") }), 0, obra).texto).toBe("Reprovado: mancha fora de 0,6 a 1,2 mm e pêndulo abaixo de 47");
    expect(erros(ponto({}))).toHaveProperty("linhas.0.d1");
    expect(erros(ponto({ d1: "200" }))).toHaveProperty("linhas.0.d2");
    expect(erros(ponto(pendulo("52")))).toEqual({});
  });
  it("obra sem limite de mancha não chama de aprovado o que ninguém limitou", () => {
    const livre = { ...obra, limites: { FE38: { lim_tex_hs_min_mm: 0, lim_tex_hs_max_mm: 100, lim_tex_hs_abs_min_mm: 0, lim_tex_vrd_min: 47 } } };
    expect(resultadoDaLinha(ponto(mancha("200")), 0, livre)).toMatchObject({ texto: "Mancha só para registro, sem limite", ruim: false });
    expect(resultadoDaLinha(ponto({ ...mancha("200"), ...pendulo("52") }), 0, livre).texto).toBe("Aprovado no pêndulo. Mancha só para registro, sem limite");
  });
});

it("a lista de registros conta o que há na ficha", () => {
  const { umidade_pct: _, ...semUmidade } = FURO;
  expect(resumoDaFicha({ ...frasco(), linhas: [linha(10, FURO), linha(11, semUmidade)] })).toBe("Obra de exemplo A. 2 furos, 1 sem umidade.");
  expect(resumoDaFicha(densimetro())).toBe("Obra de exemplo A. Estaca 122+10.");
  expect(resumoDaFicha({ ...nova("FE21"), linhas: [linha(1, {})] })).toBe("Obra de exemplo A. 1 caminhão.");
  expect(resumoDaFicha(nova("FE38"))).toBe("Obra de exemplo A. Nenhum ponto.");
});
