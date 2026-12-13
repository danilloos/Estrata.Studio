import {
  MATRIZ_EVIDENCIAS,
  resolverObrigatoriedade,
  type ContextoAplicabilidade,
  type JazidaItemKey,
  type StatusEvidencia,
} from "../jazida_catalogo/matriz";
import {
  ATRIBUTOS_NOTA,
  FAIXAS_STATUS_ESTRATA,
  PENALIZACOES_ESTRATA,
  TETOS_REVISAO,
  aplicarTetoHeterogeneidade,
  converterNotaParaStatusTecnico,
} from "../jazida_catalogo/nota";
import type {
  AtributoDetalhe,
  ConferenciaDetalhe,
  ContextoJazida,
  EntradaViabilidade,
  HeterogeneidadeDetalhe,
  ItemDetalhe,
  NotaDetalhe,
  ResultadoViabilidade,
  StatusMap,
  TetoAplicado,
} from "./tipos";
import { gerarSugestao } from "./sugestao";

/**
 * T-120 — motor de viabilidade (funções puras).
 *
 * Pipeline de `calcularViabilidade`:
 *   1. status dos 31 itens (default `nao_avaliado` — silêncio documental);
 *   2. score 0–5 por atributo (média dos itens AVALIADOS) + renormalização
 *      dos pesos 7 atributos sobre os que têm dados;
 *   3. tetos acumulativos: IN (12) + penalizações Estrata (10) — o menor
 *      `notaMax` é o limitante;
 *   4. teto de heterogeneidade de CBR (Estrata v101 — demove ≤ 1 faixa);
 *   5. teto de conferência: OBRIGATÓRIO `nao_avaliado` trava a nota no topo
 *      de "potencial em estudo";
 *   6. arredondamento 1 casa → `converterNotaParaStatusTecnico` → sugestão.
 *
 * Regra de ouro (silêncio ≠ ausência): `nao_avaliado` NÃO dispara teto "sem
 * X" — tetos de ausência exigem `ausente`/`conflitante` (má documentado);
 * silêncio fica FORA da média (atributo perde peso) e é contido pelo teto de
 * conferência. Presumir ausência por silêncio seria a lógica revogada.
 */

// ----------------------------------------------------------------------------
// Constantes de scoring
// ----------------------------------------------------------------------------

/**
 * Itens da matriz que compõem cada atributo da nota. 27 dos 31 itens —
 * ficam de fora (não pontuam, por desenho):
 * - `etapa_analisada`/`status_documental`: metadados de identificação, não
 *   qualidade de evidência;
 * - `anexo_2c`: condicionado a uso=misturas (coberto por `estudo_mistura`
 *   via REQUISITOS_USO.exigeItem, não pela nota);
 * - `estudo_mistura`: pré-requisito de uso (exigeItem), não insumo de nota.
 * `anexo_2a`/`anexo_2b` entram ambos: o inaplicável à origem resolve
 * NAO_APLICAVEL e sai da média sozinho.
 */
export const MAPA_ATRIBUTO_ITENS: Readonly<Record<string, readonly JazidaItemKey[]>> = {
  suporte: ["isc_cbr"],
  compactacao: ["proctor_intermediario", "proctor_modificado"],
  granulometria_plasticidade: ["ensaios_caracterizacao", "hrb", "mct"],
  homogeneidade: ["pocos", "boletins_sondagem", "horizontes_camadas", "amostras_lacres"],
  volume: ["volumes", "limpeza_decapagem", "topografia", "cotas"],
  aderencia_in: [
    "codigo_da_jazida",
    "relatorio_tecnico",
    "anexo_1",
    "anexo_2a",
    "anexo_2b",
    "anexo_3",
    "anexo_5",
    "conclusao_original",
  ],
  baixo_risco: ["ambiental_app", "ambiental_cavernas", "ambiental_corpos_agua", "coordenadas", "kmz"],
};

/** Score unitário por status; `null` = fora da média (renormaliza pesos). */
export const SCORE_POR_STATUS: Readonly<Record<StatusEvidencia, number | null>> = {
  ok: 5,
  parcial: 2.5,
  ausente: 0,
  conflitante: 0,
  nao_aplicavel: null,
  nao_avaliado: null,
};

/**
 * Status que caracterizam "sem resultado" para os tetos de ausência
 * (IN + Estrata): documento/ensaio sabidamente ausente ou contraditório.
 * `nao_avaliado` NÃO entra — silêncio é tratado pelo teto de conferência.
 */
const SEM_RESULTADO: readonly StatusEvidencia[] = ["ausente", "conflitante"];

/**
 * Teto de conferência do silêncio: com OBRIGATÓRIO `nao_avaliado`, a nota
 * não pode subir de "potencial em estudo" (topo da faixa). Derivado da
 * régua Estrata, não magic number.
 */
export const TETO_CONFERENCIA_NAO_AVALIADO: number =
  FAIXAS_STATUS_ESTRATA.find((f) => f.key === "potencial_em_estudo")?.notaMax ?? 3.4;

// ----------------------------------------------------------------------------
// Passo 1 — status dos itens (silêncio = nao_avaliado)
// ----------------------------------------------------------------------------

export function construirStatusMap(
  evidencias: readonly { readonly itemKey: JazidaItemKey; readonly status: StatusEvidencia }[]
): StatusMap {
  const map = new Map<JazidaItemKey, StatusEvidencia>();
  for (const ev of evidencias) map.set(ev.itemKey, ev.status);
  return map;
}

function statusDe(map: StatusMap, key: JazidaItemKey): StatusEvidencia {
  return map.get(key) ?? "nao_avaliado";
}

function semResultado(map: StatusMap, key: JazidaItemKey): boolean {
  return SEM_RESULTADO.includes(statusDe(map, key));
}

// ----------------------------------------------------------------------------
// Passo 2 — scores por atributo + renormalização de pesos
// ----------------------------------------------------------------------------

export function calcularAtributos(
  statusMap: StatusMap,
  ctx: ContextoAplicabilidade
): readonly AtributoDetalhe[] {
  const detalhes: AtributoDetalhe[] = ATRIBUTOS_NOTA.map((attr) => {
    const itens: readonly ItemDetalhe[] = (MAPA_ATRIBUTO_ITENS[attr.key] ?? []).map((key) => ({
      item_key: key,
      status: statusDe(statusMap, key),
    }));

    const scores: number[] = [];
    for (const item of itens) {
      const matrizItem = MATRIZ_EVIDENCIAS.find((i) => i.item_key === item.item_key);
      const obrig = matrizItem ? resolverObrigatoriedade(matrizItem, ctx) : "OBRIGATORIO";
      if (obrig === "NAO_APLICAVEL") continue; // estrutural (ex.: anexo_2b p/ jazida)
      const score = SCORE_POR_STATUS[item.status];
      if (score !== null) scores.push(score);
    }

    return {
      key: attr.key,
      label: attr.label,
      peso: attr.peso,
      peso_renormalizado: 0, // preenchido abaixo, quando se sabe o total ativo
      score: scores.length > 0 ? round(mean(scores), 2) : null,
      itens,
    };
  });

  const pesoAtivo = detalhes
    .filter((d) => d.score !== null)
    .reduce((soma, d) => soma + d.peso, 0);

  return detalhes.map((d) => ({
    ...d,
    peso_renormalizado: pesoAtivo > 0 && d.score !== null ? round(d.peso / pesoAtivo, 4) : 0,
  }));
}

export function calcularMediaPonderada(atributos: readonly AtributoDetalhe[]): number {
  const ativos = atributos.filter((a) => a.score !== null);
  if (ativos.length === 0) return 0;
  const soma = ativos.reduce((acc, a) => acc + (a.score as number) * a.peso, 0);
  const pesoAtivo = ativos.reduce((acc, a) => acc + a.peso, 0);
  return round(soma / pesoAtivo, 3);
}

// ----------------------------------------------------------------------------
// Passo 3 — tetos acumulativos (IN 12 + Estrata 10)
// ----------------------------------------------------------------------------

export function derivarTetos(statusMap: StatusMap, ctx: ContextoJazida): readonly TetoAplicado[] {
  const anexoOrigem: JazidaItemKey = ctx.origem === "emprestimo" ? "anexo_2b" : "anexo_2a";
  const aplicados: TetoAplicado[] = [];

  const push = (fonte: Readonly<Record<string, { readonly label: string; readonly notaMax: number }>>, key: string): void => {
    const teto = fonte[key];
    if (teto) aplicados.push({ key, label: teto.label, nota_max: teto.notaMax });
  };

  // --- IN (REVISÃO) — 12 tetos -------------------------------------------------
  if (semResultado(statusMap, "isc_cbr")) push(TETOS_REVISAO, "sem_cbr_isc_ou_expansao");
  if (semResultado(statusMap, "proctor_intermediario") && semResultado(statusMap, "proctor_modificado")) {
    push(TETOS_REVISAO, "sem_compactacao");
  }
  if (semResultado(statusMap, "ensaios_caracterizacao")) {
    push(TETOS_REVISAO, "sem_granulometria_ou_plasticidade");
  }
  if (semResultado(statusMap, "hrb") && semResultado(statusMap, "mct")) {
    push(TETOS_REVISAO, "sem_classificacao_hrb_mct");
  }
  if (ctx.moduloResilienciaAusente === true) push(TETOS_REVISAO, "sem_modulo_resiliencia");
  if (semResultado(statusMap, "pocos") && semResultado(statusMap, "horizontes_camadas")) {
    push(TETOS_REVISAO, "sem_vinculo_ensaio_poco_horizonte");
  }
  if (semResultado(statusMap, "volumes")) push(TETOS_REVISAO, "sem_volume");
  if (ctx.etapaAtual === 1) push(TETOS_REVISAO, "somente_etapa_1");
  if (ctx.revisoesConflitantes === true) push(TETOS_REVISAO, "revisoes_conflitantes");
  if (ctx.materiaOrganicaOuImpurezas === true) push(TETOS_REVISAO, "mo_ou_impurezas");
  if (ctx.soloBritaLlIpSemCorrecao === true) push(TETOS_REVISAO, "solo_brita_fora_limite_sem_correcao");
  if (ctx.soloBritaSemDosagem === true) push(TETOS_REVISAO, "solo_brita_sem_dosagem");

  // --- Estrata — 10 penalizações ----------------------------------------------
  if (semResultado(statusMap, "relatorio_tecnico")) push(PENALIZACOES_ESTRATA, "sem_relatorio");
  if (semResultado(statusMap, anexoOrigem) && semResultado(statusMap, "anexo_3")) {
    push(PENALIZACOES_ESTRATA, "sem_anexos");
  }
  if (semResultado(statusMap, "isc_cbr")) push(PENALIZACOES_ESTRATA, "sem_cbr_isc");
  if (semResultado(statusMap, "proctor_intermediario") && semResultado(statusMap, "proctor_modificado")) {
    push(PENALIZACOES_ESTRATA, "sem_proctor");
  }
  if (semResultado(statusMap, "volumes") && ctx.etapaAtual >= 3) {
    push(PENALIZACOES_ESTRATA, "sem_volume_executivo");
  }
  if (semResultado(statusMap, "coordenadas")) push(PENALIZACOES_ESTRATA, "sem_coordenada_confiavel");
  if (ctx.revisoesConflitantes === true) push(PENALIZACOES_ESTRATA, "revisoes_contraditorias");
  if (statusDe(statusMap, "codigo_da_jazida") === "conflitante") {
    push(PENALIZACOES_ESTRATA, "codigo_conflitante");
  }
  if (ctx.restricaoAmbientalImpeditiva === true) {
    push(PENALIZACOES_ESTRATA, "restricao_ambiental_impeditiva");
  }
  if (ctx.ensaiosIncompativeis === true) push(PENALIZACOES_ESTRATA, "ensaios_incompativeis");

  return aplicados;
}

// ----------------------------------------------------------------------------
// Passos 4 e 5 — heterogeneidade e conferência
// ----------------------------------------------------------------------------

function aplicarHeterogeneidade(nota: number, ctx: ContextoJazida): HeterogeneidadeDetalhe | null {
  if (ctx.cbrMedioPct === undefined || ctx.cbrMinimoPct === undefined) return null;
  const depois = aplicarTetoHeterogeneidade(nota, ctx.cbrMedioPct, ctx.cbrMinimoPct);
  return {
    cbr_medio_pct: ctx.cbrMedioPct,
    cbr_minimo_pct: ctx.cbrMinimoPct,
    nota_antes: round(nota, 2),
    nota_depois: round(depois, 2),
    aplicado: depois < nota,
  };
}

function aplicarConferencia(
  nota: number,
  statusMap: StatusMap,
  ctx: ContextoAplicabilidade
): ConferenciaDetalhe {
  const obrigatoriosNaoAvaliados = MATRIZ_EVIDENCIAS.filter(
    (item) =>
      resolverObrigatoriedade(item, ctx) === "OBRIGATORIO" &&
      statusDe(statusMap, item.item_key) === "nao_avaliado"
  ).map((item) => item.item_key);

  const cap = TETO_CONFERENCIA_NAO_AVALIADO;
  return {
    obrigatorios_nao_avaliados: obrigatoriosNaoAvaliados,
    cap,
    aplicado: obrigatoriosNaoAvaliados.length > 0 && nota > cap,
  };
}

// ----------------------------------------------------------------------------
// Orquestração
// ----------------------------------------------------------------------------

export function calcularViabilidade(entrada: EntradaViabilidade): ResultadoViabilidade {
  const { contexto } = entrada;
  const statusMap = construirStatusMap(entrada.evidencias);

  // 2. scores + média renormalizada
  const atributos = calcularAtributos(statusMap, contexto);
  const mediaPonderada = calcularMediaPonderada(atributos);

  // 3. tetos acumulativos — o menor notaMax limita
  const tetosAplicados = derivarTetos(statusMap, contexto);
  const tetoLimitante =
    tetosAplicados.length > 0
      ? tetosAplicados.reduce((menor, t) => (t.nota_max < menor.nota_max ? t : menor))
      : null;

  let nota = tetoLimitante ? Math.min(mediaPonderada, tetoLimitante.nota_max) : mediaPonderada;

  // 4. heterogeneidade de CBR (requer os dois valores)
  const heterogeneidade = aplicarHeterogeneidade(nota, contexto);
  if (heterogeneidade?.aplicado) nota = heterogeneidade.nota_depois;

  // 5. conferência do silêncio
  const conferencia = aplicarConferencia(nota, statusMap, contexto);
  if (conferencia.aplicado) nota = conferencia.cap;

  // 6. arredondamento + status técnico
  const notaFinal = round(Math.max(0, Math.min(nota, 5)), 1);
  const iscStatus = statusDe(statusMap, "isc_cbr");
  const statusTecnico = converterNotaParaStatusTecnico(notaFinal, {
    ausenciaDadoEssencial: iscStatus !== "ok" && iscStatus !== "parcial",
    desempenhoRuimComprovado:
      contexto.desempenhoRuimComprovado === true ||
      contexto.restricaoAmbientalImpeditiva === true ||
      contexto.ensaiosIncompativeis === true ||
      (contexto.cbrMedioPct !== undefined && contexto.cbrMedioPct < 2),
  });

  const notaDetalhe: NotaDetalhe = {
    media_ponderada: mediaPonderada,
    atributos,
    tetos_aplicados: tetosAplicados,
    teto_limitante: tetoLimitante,
    heterogeneidade,
    conferencia,
    nota_final: notaFinal,
  };

  const sugestao = gerarSugestao({ contexto, statusMap, nota: notaFinal, statusTecnico, conferencia });

  return {
    nota: notaFinal,
    statusTecnico,
    conclusao: sugestao.conclusao,
    confianca: sugestao.confianca,
    usoIndicado: sugestao.usoIndicado,
    insRef: sugestao.insRef,
    acaoRecomendada: sugestao.acaoRecomendada,
    notaDetalhe,
    sugestaoAutomatica: sugestao.sugestaoAutomatica,
  };
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function mean(valores: readonly number[]): number {
  return valores.reduce((a, b) => a + b, 0) / valores.length;
}

/** Arredondamento decimal seguro (nunca `+= 0.1` — lição §Licoes). */
function round(n: number, casas: number): number {
  const fator = 10 ** casas;
  return Math.round(n * fator) / fator;
}
