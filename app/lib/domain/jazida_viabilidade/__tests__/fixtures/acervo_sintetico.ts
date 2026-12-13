import type { EvidenciaEntrada, EntradaViabilidade } from "../../tipos";
import type { ConclusaoViabilidade } from "../../../jazida_catalogo/nota";

/**
 * Acervo SINTÉTICO de regressão do motor de viabilidade (T-120, T-283).
 *
 * Seis jazidas fictícias (ids neutros `J-SINT-*`), em dois perfis que cobrem os
 * extremos da calibração: Etapa 1 só com solo classificado (nota 1,5, inconclusiva)
 * e Etapa 3 completa com módulo de resiliência ausente (teto mecanicista 3,0).
 * Cada ficha lista só os itens não-OK da matriz de 17; `completarComOk` preenche
 * os demais como `ok`. Nenhum dado de jazida real.
 */

/** Chaves da matriz de 31 cobertas pela matriz de 17 itens (→ 14 chaves). */
const CHAVES_BASE: readonly EvidenciaEntrada["itemKey"][] = [
  "codigo_da_jazida",
  "relatorio_tecnico",
  "anexo_2a",
  "topografia",
  "pocos",
  "ensaios_caracterizacao",
  "isc_cbr",
  "proctor_intermediario",
  "proctor_modificado",
  "amostras_lacres",
  "volumes",
  "kmz",
  "hrb",
  "mct",
];

function ev(itemKey: string, status: EvidenciaEntrada["status"]): EvidenciaEntrada {
  return { itemKey: itemKey as EvidenciaEntrada["itemKey"], status };
}

/** Completa as chaves ausentes com `ok` (não listado = OK). */
function completarComOk(lista: readonly EvidenciaEntrada[]): readonly EvidenciaEntrada[] {
  const presentes = new Set(lista.map((e) => e.itemKey));
  const faltantes = CHAVES_BASE.filter((k) => !presentes.has(k)).map((k) => ev(k, "ok"));
  return [...lista, ...faltantes];
}

export interface CasoAcervo {
  readonly id: string;
  readonly entrada: EntradaViabilidade;
  readonly notaEsperada: number;
  readonly conclusaoEsperada: ConclusaoViabilidade;
}

function etapa1(id: string): CasoAcervo {
  return {
    id,
    entrada: {
      contexto: { origem: "jazida", etapaAtual: 1, moduloResilienciaAusente: true },
      evidencias: completarComOk([
        ev("relatorio_tecnico", "parcial"), ev("anexo_2a", "parcial"),
        ev("kmz", "ausente"), ev("topografia", "ausente"),
        ev("pocos", "ausente"), ev("isc_cbr", "ausente"),
        ev("proctor_intermediario", "ausente"), ev("proctor_modificado", "ausente"),
        ev("amostras_lacres", "ausente"), ev("ensaios_caracterizacao", "ausente"),
        ev("hrb", "ok"), ev("mct", "ok"),
      ]),
    },
    notaEsperada: 1.5,
    conclusaoEsperada: "inconclusiva",
  };
}

function etapa3(id: string): CasoAcervo {
  return {
    id,
    entrada: {
      contexto: { origem: "jazida", etapaAtual: 3, moduloResilienciaAusente: true },
      evidencias: completarComOk([ev("hrb", "ok"), ev("mct", "ok")]),
    },
    notaEsperada: 3,
    conclusaoEsperada: "viavel_com_restricoes",
  };
}

export const ACERVO_SINTETICO: readonly CasoAcervo[] = [
  etapa1("J-SINT-E1-A"),
  etapa1("J-SINT-E1-B"),
  etapa1("J-SINT-E1-C"),
  etapa3("J-SINT-E3-A"),
  etapa3("J-SINT-E3-B"),
  etapa3("J-SINT-E3-C"),
];
