import {
  MATRIZ_EVIDENCIAS,
  resolverObrigatoriedade,
  type JazidaItemKey,
  type StatusEvidencia,
} from "../jazida_catalogo/matriz";
import {
  ACAO_RECOMENDADA_LABEL,
  CONCLUSAO_VIABILIDADE_LABEL,
  type AcaoRecomendada,
  type Confianca,
  type ConclusaoViabilidade,
  type StatusTecnico,
} from "../jazida_catalogo/nota";
import {
  REQUISITOS_USO,
  USO_INDICADO_LABEL,
  usoSugeridoPorCbr,
  type RequisitoUso,
  type UsoIndicado,
} from "../jazida_catalogo/requisitos_uso";
import type {
  ConferenciaDetalhe,
  ContextoJazida,
  StatusMap,
  SugestaoAutomatica,
} from "./tipos";

/**
 * T-120 — sugestão automática (conclusão/ação/uso/confiança/parecer).
 *
 * O motor grava a sugestão; o humano valida (`validado_por`/`validado_em`
 * em `jazida_analise` são admin-only). Toda a lógica aqui é pura e derivada
 * do status map + contexto — sem I/O, sem aleatoriedade, determinística.
 */

export interface EntradaSugestao {
  readonly contexto: ContextoJazida;
  readonly statusMap: StatusMap;
  readonly nota: number;
  readonly statusTecnico: StatusTecnico;
  readonly conferencia: ConferenciaDetalhe;
}

export interface SugestaoViabilidade {
  readonly conclusao: ConclusaoViabilidade;
  readonly confianca: Confianca;
  readonly usoIndicado: UsoIndicado;
  readonly insRef: readonly string[];
  readonly acaoRecomendada: AcaoRecomendada;
  readonly sugestaoAutomatica: SugestaoAutomatica;
}

/** Lacuna relevante: obrigatório silencioso, ausente ou contraditório. */
const STATUS_LACUNA: readonly StatusEvidencia[] = ["nao_avaliado", "ausente", "conflitante"];

function statusDe(map: StatusMap, key: JazidaItemKey): StatusEvidencia {
  return map.get(key) ?? "nao_avaliado";
}

function semResultadoUtilizavel(map: StatusMap, key: JazidaItemKey): boolean {
  return statusDe(map, key) !== "ok" && statusDe(map, key) !== "parcial";
}

// ----------------------------------------------------------------------------
// Conclusão, confiança e uso indicado
// ----------------------------------------------------------------------------

/** De-para status técnico (4) → conclusão de viabilidade (4). */
export function concluirPorStatus(statusTecnico: StatusTecnico): ConclusaoViabilidade {
  switch (statusTecnico) {
    case "apta_para_pavimento":
      return "viavel";
    case "apta_com_condicionantes":
      return "viavel_com_restricoes";
    case "nao_apta_para_pavimento":
      return "inviavel";
    case "inconclusiva_para_pavimento":
      return "inconclusiva";
  }
}

export function calcularConfianca(statusMap: StatusMap, contexto: ContextoJazida): Confianca {
  const obrigatorios = MATRIZ_EVIDENCIAS.filter(
    (item) => resolverObrigatoriedade(item, contexto) === "OBRIGATORIO"
  );
  if (obrigatorios.length === 0) return "media";

  const naoOk = obrigatorios.filter((item) => statusDe(statusMap, item.item_key) !== "ok");
  if (naoOk.length === 0) return "alta";

  // Essencial sem resultado utilizável, ou > 30% dos obrigatórios em lacuna.
  const emLacuna = obrigatorios.filter((item) => STATUS_LACUNA.includes(statusDe(statusMap, item.item_key)));
  if (semResultadoUtilizavel(statusMap, "isc_cbr") || emLacuna.length / obrigatorios.length > 0.3) {
    return "baixa";
  }
  return "media";
}

export function indicarUso(statusMap: StatusMap, contexto: ContextoJazida): UsoIndicado {
  // Destino de mistura declarado: o uso é o estudo específico (exige item).
  if (contexto.usosPretendidos?.includes("misturas")) return "mistura";

  // ISC/CBR utilizável + CBR médio conhecido → faixa ET-GEO/03.
  const iscUtilizavel = !semResultadoUtilizavel(statusMap, "isc_cbr");
  if (iscUtilizavel && contexto.cbrMedioPct !== undefined) {
    switch (usoSugeridoPorCbr(contexto.cbrMedioPct)) {
      case "sub_base":
        return "sub_base";
      case "reforco":
        return "reforco";
      case "subleito":
        return "subleito";
      case "insuficiente":
        return "uso_nao_estrutural";
    }
  }
  return "sem_indicacao";
}

export function insRefsParaUso(uso: UsoIndicado): readonly string[] {
  const requisito = (REQUISITOS_USO as Readonly<Record<string, RequisitoUso | undefined>>)[uso];
  return requisito?.insRefs ?? [];
}

// ----------------------------------------------------------------------------
// Ação recomendada (escada — primeira condição que casa vence)
// ----------------------------------------------------------------------------

export function recomendarAcao(
  statusMap: StatusMap,
  contexto: ContextoJazida,
  nota: number,
  statusTecnico: StatusTecnico
): AcaoRecomendada {
  const anexoOrigem: JazidaItemKey = contexto.origem === "emprestimo" ? "anexo_2b" : "anexo_2a";

  if (contexto.restricaoAmbientalImpeditiva === true) return "avaliar_restricao_ambiental";
  if (statusTecnico === "nao_apta_para_pavimento") return "descartar_pavimento";
  if (semResultadoUtilizavel(statusMap, "isc_cbr")) return "complementar_ensaios";
  if (nota >= 4.0) return "liberar_estudo_pavimento";
  if (semResultadoUtilizavel(statusMap, "topografia") && contexto.etapaAtual >= 3) {
    return "complementar_topografia";
  }
  if (
    contexto.soloBritaSemDosagem === true ||
    contexto.soloBritaLlIpSemCorrecao === true ||
    contexto.materiaOrganicaOuImpurezas === true
  ) {
    return "estudar_mistura_tratamento";
  }
  if (
    statusDe(statusMap, "codigo_da_jazida") === "conflitante" ||
    semResultadoUtilizavel(statusMap, "relatorio_tecnico") ||
    semResultadoUtilizavel(statusMap, anexoOrigem)
  ) {
    return "revisar_documentacao";
  }
  if (contexto.revisoesConflitantes === true) return "depurar_revisoes";
  return "complementar_ensaios";
}

// ----------------------------------------------------------------------------
// Lacunas prioritárias e parecer
// ----------------------------------------------------------------------------

export function lacunasPrioritarias(statusMap: StatusMap, contexto: ContextoJazida): readonly string[] {
  const lacunas = MATRIZ_EVIDENCIAS.filter(
    (item) =>
      resolverObrigatoriedade(item, contexto) !== "NAO_APLICAVEL" &&
      STATUS_LACUNA.includes(statusDe(statusMap, item.item_key))
  ).map((item) => item.label);

  // Item fora da matriz 31 cuja ausência tem teto próprio (IN 3,0).
  if (contexto.moduloResilienciaAusente === true) {
    lacunas.push("Parâmetros mecanicistas (MR/Poisson)");
  }
  return lacunas;
}

export function gerarParecer(
  nota: number,
  conclusao: ConclusaoViabilidade,
  usoIndicado: UsoIndicado,
  acao: AcaoRecomendada,
  lacunas: readonly string[]
): string {
  const partes: string[] = [
    `Nota ${nota.toFixed(1).replace(".", ",")} — ${CONCLUSAO_VIABILIDADE_LABEL[conclusao].toLowerCase()} ` +
      `para ${USO_INDICADO_LABEL[usoIndicado].toLowerCase()}. Ação sugerida: ${ACAO_RECOMENDADA_LABEL[acao].toLowerCase()}.`,
  ];
  if (lacunas.length > 0) {
    partes.push(`Lacunas prioritárias: ${lacunas.slice(0, 5).join("; ")}${lacunas.length > 5 ? "; …" : "."}`);
  }
  return partes.join(" ");
}

// ----------------------------------------------------------------------------
// Orquestração
// ----------------------------------------------------------------------------

export function gerarSugestao(entrada: EntradaSugestao): SugestaoViabilidade {
  const { contexto, statusMap, nota, statusTecnico } = entrada;

  const conclusao = concluirPorStatus(statusTecnico);
  const confianca = calcularConfianca(statusMap, contexto);
  const usoIndicado = indicarUso(statusMap, contexto);
  const insRef = insRefsParaUso(usoIndicado);
  const acaoRecomendada = recomendarAcao(statusMap, contexto, nota, statusTecnico);
  const lacunas = lacunasPrioritarias(statusMap, contexto);

  const sugestaoAutomatica: SugestaoAutomatica = {
    parecer_sugerido: gerarParecer(nota, conclusao, usoIndicado, acaoRecomendada, lacunas),
    conclusao_sugerida: conclusao,
    acao_recomendada: acaoRecomendada,
    uso_indicado: usoIndicado,
    confianca: confianca,
    lacunas_prioritarias: lacunas,
  };

  return { conclusao, confianca, usoIndicado, insRef, acaoRecomendada, sugestaoAutomatica };
}
