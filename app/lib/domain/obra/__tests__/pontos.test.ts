import { describe, it, expect } from "vitest";
import {
  CAMADAS, FILTRO_PONTOS_PADRAO, SEM_ANALISE, acaoAbrir, aplicarParamsDePontos, contarPorCamada,
  enquadramentoPontos, filtrarPontos, filtroPontosDeParams, pontosParaGeoJson, vistaDeParams,
  type PontoMaterial, type ValoresPermitidos,
} from "../pontos";

function ponto(over: Partial<PontoMaterial> & { id: string }): PontoMaterial {
  return {
    camada: "furos", titulo: "SP-01", codigo: null, detalhe: null, rodovia: null, km: null,
    coord: [-39, -8], projeto_id: null, obra_id: null, furo_tipo: null, furo_status: null,
    furo_origem: null, jazida_status: null, jazida_conf: null, ...over,
  };
}
const ids = (ps: PontoMaterial[]) => ps.map((p) => p.id);
const GERAL = { concessao: null, rodovia: null, kmDe: null, kmAte: null, q: "" };
const OK: ValoresPermitidos = {
  furoTipos: ["spt", "trado"], furoStatus: ["rascunho", "concluida"], furoOrigens: ["campo"],
  jazidaStatus: ["apta_para_pavimento", SEM_ANALISE], jazidaConf: ["alta"],
};

describe("filtrarPontos (T-212)", () => {
  it("esconde camadas fora de `camadas`", () => {
    const ps = [ponto({ id: "f" }), ponto({ id: "u", camada: "usinas" })];
    expect(ids(filtrarPontos(ps, GERAL, { ...FILTRO_PONTOS_PADRAO, camadas: ["usinas"] }))).toEqual(["u"]);
  });
  it("concessão só vale para quem tem projeto: jazida sem projeto passa", () => {
    const ps = [
      ponto({ id: "f1", projeto_id: "p1" }), ponto({ id: "f2", projeto_id: "p2" }),
      ponto({ id: "j", camada: "jazidas", projeto_id: null }),
    ];
    expect(ids(filtrarPontos(ps, { ...GERAL, concessao: "p1" }, FILTRO_PONTOS_PADRAO))).toEqual(["f1", "j"]);
  });
  it("rodovia e km: bordas incluídas, ponto sem rodovia/km passa, km invertido igual", () => {
    const ps = [
      ponto({ id: "k10", rodovia: "BR-116", km: 10 }), ponto({ id: "k20", rodovia: "BR-116", km: 20 }),
      ponto({ id: "k21", rodovia: "BR-116", km: 21 }), ponto({ id: "b101", rodovia: "BR-101", km: 15 }),
      ponto({ id: "u", camada: "usinas", rodovia: null, km: null }),
    ];
    const g = { ...GERAL, rodovia: "BR-116", kmDe: 10, kmAte: 20 };
    expect(ids(filtrarPontos(ps, g, FILTRO_PONTOS_PADRAO))).toEqual(["k10", "k20", "u"]);
    expect(ids(filtrarPontos(ps, { ...g, kmDe: 20, kmAte: 10 }, FILTRO_PONTOS_PADRAO))).toEqual(["k10", "k20", "u"]);
  });
  it("busca ignora acento e caixa", () => {
    const ps = [ponto({ id: "p", camada: "pedreiras", titulo: "Pedreira São João" }), ponto({ id: "x" })];
    expect(ids(filtrarPontos(ps, { ...GERAL, q: "sao joao" }, FILTRO_PONTOS_PADRAO))).toEqual(["p"]);
  });
  it("filtros de furo só tocam furos; de jazida só jazidas/pedreiras; listas combinam por E", () => {
    const ps = [
      ponto({ id: "spt", furo_tipo: "spt", furo_status: "concluida", furo_origem: "campo" }),
      ponto({ id: "trado", furo_tipo: "trado" }),
      ponto({ id: "spt2", furo_tipo: "spt", furo_status: "rascunho", furo_origem: "campo" }),
      ponto({ id: "j1", camada: "jazidas", jazida_status: SEM_ANALISE }),
      ponto({ id: "j2", camada: "pedreiras", jazida_status: "apta_para_pavimento" }),
    ];
    expect(ids(filtrarPontos(ps, GERAL, { ...FILTRO_PONTOS_PADRAO, furoTipos: ["spt"] }))).toEqual(["spt", "spt2", "j1", "j2"]);
    expect(ids(filtrarPontos(ps, GERAL, { ...FILTRO_PONTOS_PADRAO, jazidaStatus: [SEM_ANALISE] }))).toEqual(["spt", "trado", "spt2", "j1"]);
    expect(ids(filtrarPontos(ps, GERAL, { ...FILTRO_PONTOS_PADRAO, furoStatus: ["concluida"], furoOrigens: ["campo"] }))).toEqual(["spt", "j1", "j2"]);
  });
});

describe("contagem, GeoJSON e enquadramento", () => {
  it("contarPorCamada devolve as quatro chaves", () => {
    expect(contarPorCamada([ponto({ id: "a" }), ponto({ id: "b", camada: "usinas" })]))
      .toEqual({ furos: 1, jazidas: 0, pedreiras: 0, usinas: 1 });
  });
  it("ponto sem coordenada fica fora do GeoJSON e do enquadramento", () => {
    const ps = [ponto({ id: "a", coord: [-39, -8] }), ponto({ id: "b", coord: null })];
    const fc = pontosParaGeoJson(ps);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0].properties).toEqual({ pontoId: "a", camada: "furos", icone: "furo" });
    expect(enquadramentoPontos([])).toBeNull();
    expect(enquadramentoPontos([ponto({ id: "b", coord: null })])).toBeNull();
    expect(enquadramentoPontos([ponto({ id: "a", coord: [-39, -8] }), ponto({ id: "c", coord: [-40, -9] })]))
      .toEqual([[-40, -9], [-39, -8]]);
  });
});

describe("URL dos pontos", () => {
  it("padrão não escreve nada", () => {
    expect(aplicarParamsDePontos(new URLSearchParams(), "obras", FILTRO_PONTOS_PADRAO).toString()).toBe("");
    expect(aplicarParamsDePontos(new URLSearchParams(), "materiais", FILTRO_PONTOS_PADRAO).toString()).toBe("vista=materiais");
  });
  it("ida e volta", () => {
    const p = new URLSearchParams("vista=materiais&camadas=furos,usinas&furo_tipo=spt");
    expect(vistaDeParams(p)).toBe("materiais");
    const f = filtroPontosDeParams(p, OK);
    expect(f).toEqual({ ...FILTRO_PONTOS_PADRAO, camadas: ["furos", "usinas"], furoTipos: ["spt"] });
    expect(aplicarParamsDePontos(new URLSearchParams(), "materiais", f).toString())
      .toBe("vista=materiais&camadas=furos%2Cusinas&furo_tipo=spt");
  });
  it("valores desconhecidos são ignorados", () => {
    expect(vistaDeParams(new URLSearchParams("vista=bar"))).toBe("obras");
    expect(filtroPontosDeParams(new URLSearchParams("camadas=foo"), OK).camadas).toEqual([...CAMADAS]);
    expect(filtroPontosDeParams(new URLSearchParams("furo_tipo=xyz,spt"), OK).furoTipos).toEqual(["spt"]);
  });
  it("voltar para obras remove as sete chaves e mantém q/next", () => {
    const p = new URLSearchParams("q=x&next=%2Ffichas&vista=materiais&camadas=furos&furo_tipo=spt&furo_status=concluida&furo_origem=campo&jazida_status=x&jazida_conf=alta");
    expect(aplicarParamsDePontos(p, "obras", FILTRO_PONTOS_PADRAO).toString()).toBe("q=x&next=%2Ffichas");
  });
});

describe("acaoAbrir", () => {
  const ativa = { id: "o1", projeto_id: "p1" };
  it("usina com obra entra na obra; sem obra não abre", () => {
    expect(acaoAbrir(ponto({ id: "u", camada: "usinas", obra_id: "o9" }), null)).toEqual({ tipo: "entrar", obraId: "o9", href: "/usinas/u" });
    expect(acaoAbrir(ponto({ id: "u", camada: "usinas", obra_id: null }), ativa)).toEqual({ tipo: "sem_obra" });
  });
  it("T-281: furo sempre abre a sondagem, com ou sem obra ativa, de qualquer concessão (DECISÃO-128)", () => {
    const link = { tipo: "link", href: "/sondagens/f", rotulo: "Abrir sondagem" };
    expect(acaoAbrir(ponto({ id: "f", projeto_id: "p1" }), ativa)).toEqual(link);
    expect(acaoAbrir(ponto({ id: "f", projeto_id: "p2" }), ativa)).toEqual(link);
    expect(acaoAbrir(ponto({ id: "f", projeto_id: "p1" }), null)).toEqual(link);
  });
  it("jazida/pedreira abre com qualquer obra ativa", () => {
    expect(acaoAbrir(ponto({ id: "j", camada: "pedreiras" }), ativa)).toEqual({ tipo: "link", href: "/jazidas/j" });
    expect(acaoAbrir(ponto({ id: "j", camada: "jazidas" }), null)).toEqual({ tipo: "sem_obra" });
  });
});
