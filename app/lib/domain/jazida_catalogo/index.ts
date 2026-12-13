/**
 * Catálogo TS de jazidas — código-como-configuração (padrão `ensaio_catalogo`).
 *
 * Fonte única para o motor de viabilidade (T-120), o importador do acervo
 * BD GPV (T-121) e as telas da Frente CLJ. Sem persistência própria —
 * o schema vive na mig 0063; este catálogo espelha enums e codifica as
 * regras de análise que o banco não expressa.
 *
 * Módulos:
 * - `matriz` — 31 itens de evidência (superconjunto IN §6 + v103 + v108),
 *   aplicabilidade por etapa/origem/uso e pesos 3:2:1
 * - `checklists` — requisitos documentais verbatim IN §5 (E1–E4)
 * - `requisitos_uso` — envelopes mínimos por uso pretendido + faixas CBR
 * - `nota` — atributos ponderados, tetos, faixas 6-status e conversores
 */

// ----------------------------------------------------------------------------
// matriz.ts
// ----------------------------------------------------------------------------

export type {
  EtapaInvestigacao,
  OrigemJazida,
  UsoPretendido,
  GrupoEvidencia,
  ProvenienciaItem,
  Aplicabilidade,
  Obrigatoriedade,
  ObrigatoriedadePonderavel,
  ContextoAplicabilidade,
  ItemMatriz,
  JazidaItemKey,
  StatusEvidencia,
} from "./matriz";

export {
  MATRIZ_EVIDENCIAS,
  STATUS_EVIDENCIA,
  STATUS_EVIDENCIA_LABEL,
  GRUPO_LABEL,
  PROVENIENCIA_LABEL,
  PESO_OBRIGATORIEDADE,
  resolverObrigatoriedade,
  getItem,
  isItemKey,
} from "./matriz";

// ----------------------------------------------------------------------------
// checklists.ts
// ----------------------------------------------------------------------------

export type { ChecklistEtapaRow } from "./checklists";

export {
  CHECKLIST_ETAPA_1,
  CHECKLIST_ETAPA_2,
  CHECKLIST_ETAPA_3,
  CHECKLIST_ETAPA_4,
  CHECKLISTS,
  getChecklistEtapa,
} from "./checklists";

// ----------------------------------------------------------------------------
// requisitos_uso.ts
// ----------------------------------------------------------------------------

export type {
  UsoIndicado,
  UsoPavimentacional,
  UsoRequisitado,
  RequisitoUso,
  UsoSugeridoCbr,
  FaixaCbr,
} from "./requisitos_uso";

export {
  USO_INDICADO_LABEL,
  USOS_PAVIMENTACAO,
  REQUISITOS_USO,
  FAIXAS_CBR,
  usoSugeridoPorCbr,
} from "./requisitos_uso";

// ----------------------------------------------------------------------------
// nota.ts
// ----------------------------------------------------------------------------

export type {
  ConclusaoViabilidade,
  StatusTecnico,
  Confianca,
  AcaoRecomendada,
  AcaoRevisao,
  AtributoNota,
  TetoNota,
  FaixaStatusEstrata,
  ContextoConversaoStatus,
} from "./nota";

export {
  CONCLUSAO_VIABILIDADE_LABEL,
  STATUS_TECNICO_LABEL,
  CONFIANCA_LABEL,
  ACAO_RECOMENDADA_LABEL,
  ATRIBUTOS_NOTA,
  TETOS_REVISAO,
  PENALIZACOES_ESTRATA,
  FAIXAS_STATUS_ESTRATA,
  converterNotaParaStatusTecnico,
  aplicarTetoHeterogeneidade,
  ACAO_REVISAO_PARA_ACAO,
  ERRO_MEDIO_TETO_CONFERENCIA,
} from "./nota";
