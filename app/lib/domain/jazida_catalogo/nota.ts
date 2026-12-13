import type { UsoSugeridoCbr } from "./requisitos_uso";
import { usoSugeridoPorCbr } from "./requisitos_uso";

/**
 * Regras de nota (0,0–5,0) e conversão nota → status técnico.
 *
 * Fontes: INSTRUÇÕES_ANALISE_VIABILIDADE_JAZIDAS.md (REVISÃO — 7 atributos
 * ponderados + 12 tetos), planilha Estrata v101 (teto de heterogeneidade de
 * CBR + faixas 6-status + penalizações) e v108 (mapeamento de ações).
 * Espelha `SPECS-Pavicycle.studio.md §Jazidas §4`.
 *
 * Regra de ouro (Estrata + IN): **nunca** emitir Apta/Não apta com dado
 * essencial faltando — `ausenciaDadoEssencial` força inconclusiva antes de
 * qualquer faixa (early return em `converterNotaParaStatusTecnico`).
 *
 * Regra do NAO_AVALIADO (silêncio documental): evidências `nao_avaliado`
 * ficam FORA da média ponderada; enquanto houver item OBRIGATÓRIO em
 * NAO_AVALIADO a nota não pode subir de faixa — aplicada pelo motor (T-120),
 * que também decide quais tetos/penalizações incidem em cada caso.
 * Este módulo é o dicionário de dados + conversores puros.
 */

// ----------------------------------------------------------------------------
// Enums canônicos (espelham CHECKs da mig 0063)
// ----------------------------------------------------------------------------

/** `jazida_analise.conclusao_viabilidade`. */
export type ConclusaoViabilidade = "viavel" | "viavel_com_restricoes" | "inviavel" | "inconclusiva";

/** `jazida_analise.status_tecnico`. */
export type StatusTecnico =
  | "apta_para_pavimento"
  | "apta_com_condicionantes"
  | "nao_apta_para_pavimento"
  | "inconclusiva_para_pavimento";

/** `jazida_analise.confianca`. */
export type Confianca = "alta" | "media" | "baixa";

/** `jazida_analise.acao_recomendada` (10 valores Estrata). */
export type AcaoRecomendada =
  | "liberar_estudo_pavimento"
  | "complementar_ensaios"
  | "complementar_topografia"
  | "revisar_documentacao"
  | "depurar_revisoes"
  | "avaliar_restricao_ambiental"
  | "avaliar_acesso_logistica"
  | "estudar_mistura_tratamento"
  | "solicitar_ocr_conversao"
  | "descartar_pavimento";

export const CONCLUSAO_VIABILIDADE_LABEL: Readonly<Record<ConclusaoViabilidade, string>> = {
  viavel: "Viável",
  viavel_com_restricoes: "Viável com restrições",
  inviavel: "Inviável",
  inconclusiva: "Inconclusiva",
};

export const STATUS_TECNICO_LABEL: Readonly<Record<StatusTecnico, string>> = {
  apta_para_pavimento: "Apta para pavimento",
  apta_com_condicionantes: "Apta com condicionantes",
  nao_apta_para_pavimento: "Não apta para pavimento",
  inconclusiva_para_pavimento: "Inconclusiva para pavimento",
};

export const CONFIANCA_LABEL: Readonly<Record<Confianca, string>> = {
  alta: "Alta",
  media: "Média",
  baixa: "Baixa",
};

export const ACAO_RECOMENDADA_LABEL: Readonly<Record<AcaoRecomendada, string>> = {
  liberar_estudo_pavimento: "Liberar estudo de pavimento",
  complementar_ensaios: "Complementar ensaios",
  complementar_topografia: "Complementar topografia",
  revisar_documentacao: "Revisar documentação",
  depurar_revisoes: "Depurar revisões",
  avaliar_restricao_ambiental: "Avaliar restrição ambiental",
  avaliar_acesso_logistica: "Avaliar acesso/logística",
  estudar_mistura_tratamento: "Estudar mistura/tratamento",
  solicitar_ocr_conversao: "Solicitar OCR/conversão",
  descartar_pavimento: "Descartar para pavimento",
};

// ----------------------------------------------------------------------------
// Atributos ponderados da nota (IN REVISÃO, soma = 1,00)
// ----------------------------------------------------------------------------

export interface AtributoNota {
  readonly key: string;
  readonly label: string;
  readonly peso: number;
}

/** 7 atributos — pesos somam exatamente 1,00 (testado). */
export const ATRIBUTOS_NOTA: readonly AtributoNota[] = [
  { key: "suporte", label: "Suporte (CBR/ISC)", peso: 0.3 },
  { key: "compactacao", label: "Compactação (Proctor)", peso: 0.15 },
  { key: "granulometria_plasticidade", label: "Granulometria e plasticidade", peso: 0.2 },
  { key: "homogeneidade", label: "Homogeneidade", peso: 0.1 },
  { key: "volume", label: "Volume disponível", peso: 0.1 },
  { key: "aderencia_in", label: "Aderência à IN", peso: 0.1 },
  { key: "baixo_risco", label: "Baixo risco (ambiental/acesso)", peso: 0.05 },
];

// ----------------------------------------------------------------------------
// Tetos da revisão (IN — 12) e penalizações Estrata (10)
// ----------------------------------------------------------------------------

export interface TetoNota {
  readonly label: string;
  /** Nota máxima admissível quando o teto incide. */
  readonly notaMax: number;
}

/** Tetos da IN (REVISÃO): cap na nota quando a condição incide. */
export const TETOS_REVISAO: Readonly<Record<string, TetoNota>> = {
  sem_cbr_isc_ou_expansao: { label: "Sem CBR/ISC ou sem expansão", notaMax: 2.0 },
  sem_compactacao: { label: "Sem ensaio de compactação", notaMax: 2.5 },
  sem_granulometria_ou_plasticidade: { label: "Sem granulometria ou sem LL/LP/IP", notaMax: 2.5 },
  sem_classificacao_hrb_mct: { label: "Sem classificação HRB e MCT", notaMax: 3.0 },
  sem_modulo_resiliencia: { label: "Sem módulo de resiliência", notaMax: 3.0 },
  sem_vinculo_ensaio_poco_horizonte: { label: "Sem vínculo ensaio–poço–horizonte", notaMax: 3.0 },
  sem_volume: { label: "Sem volume estimado", notaMax: 3.2 },
  somente_etapa_1: { label: "Somente Etapa 1 executada", notaMax: 1.5 },
  revisoes_conflitantes: { label: "Revisões conflitantes entre etapas", notaMax: 2.5 },
  mo_ou_impurezas: { label: "Matéria orgânica ou impurezas", notaMax: 1.9 },
  solo_brita_fora_limite_sem_correcao: { label: "Solo-brita LL ≥ 40/IP ≥ 18 sem correção", notaMax: 2.5 },
  solo_brita_sem_dosagem: { label: "Solo-brita sem dosagem de mistura", notaMax: 2.8 },
};

/** Penalizações da planilha Estrata: cap alternativo aplicado pelo motor. */
export const PENALIZACOES_ESTRATA: Readonly<Record<string, TetoNota>> = {
  sem_relatorio: { label: "Sem relatório técnico", notaMax: 2.0 },
  sem_anexos: { label: "Sem anexos 2A/2B/3", notaMax: 2.5 },
  sem_cbr_isc: { label: "Sem CBR/ISC", notaMax: 2.0 },
  sem_proctor: { label: "Sem Proctor", notaMax: 3.0 },
  sem_volume_executivo: { label: "Sem volume executivo", notaMax: 3.0 },
  sem_coordenada_confiavel: { label: "Sem coordenada confiável", notaMax: 3.5 },
  revisoes_contraditorias: { label: "Revisões contraditórias", notaMax: 2.5 },
  codigo_conflitante: { label: "Código de jazida conflitante", notaMax: 2.0 },
  restricao_ambiental_impeditiva: { label: "Restrição ambiental impeditiva", notaMax: 1.0 },
  ensaios_incompativeis: { label: "Ensaios incompatíveis entre si", notaMax: 1.0 },
};

// ----------------------------------------------------------------------------
// Faixas 6-status Estrata (tabela de referência, NÃO é o enum do banco)
// ----------------------------------------------------------------------------

export interface FaixaStatusEstrata {
  readonly key: string;
  readonly label: string;
  readonly notaMin: number;
  readonly notaMax: number;
}

/**
 * Faixas da planilha Estrata em ordem DESCENDENTE de nota, com overlap
 * intencional entre "potencial_em_estudo" e "condicionada_tratamento_mistura"
 * (2,0–3,4) — o desempate é contextual (motor T-120). `findIndex` pega a
 * PRIMEIRA correspondência.
 *
 * Distinção importante: esta tabela é a régua de leitura da nota;
 * `conclusao_viabilidade` do banco tem apenas 4 valores — o de-para
 * 6-status → 4-status é responsabilidade do motor.
 */
export const FAIXAS_STATUS_ESTRATA: readonly FaixaStatusEstrata[] = [
  { key: "viavel_para_pavimento", label: "Viável para pavimento", notaMin: 4.5, notaMax: 5.0 },
  { key: "viavel_com_restricoes", label: "Viável com restrições", notaMin: 3.5, notaMax: 4.4 },
  { key: "potencial_em_estudo", label: "Potencial em estudo", notaMin: 2.5, notaMax: 3.4 },
  { key: "condicionada_tratamento_mistura", label: "Condicionada a tratamento/mistura", notaMin: 2.0, notaMax: 3.4 },
  { key: "inconclusiva", label: "Inconclusiva", notaMin: 1.0, notaMax: 2.4 },
  { key: "inviavel", label: "Inviável", notaMin: 0.0, notaMax: 0.9 },
];

// ----------------------------------------------------------------------------
// Conversão nota → status técnico
// ----------------------------------------------------------------------------

export interface ContextoConversaoStatus {
  /**
   * Dado essencial faltando (CBR/ISC, expansão, granulometria…): regra de
   * ouro — retorna inconclusiva independente da nota.
   */
  readonly ausenciaDadoEssencial?: boolean;
  /**
   * Desempenho ruim COMPROVADO por ensaio (não é falta de dado): abaixo de
   * 2,0 permite emitir não apta em vez de inconclusiva.
   */
  readonly desempenhoRuimComprovado?: boolean;
}

/**
 * Converte nota (0,0–5,0) em `status_tecnico` (enum mig 0063).
 *
 * Faixas: ≥ 4,0 apta · 2,0–3,9 apta com condicionantes (a distinção
 * 3,0–3,9 vs 2,0–2,9 — "condicionada a tratamento/mistura" — vive no
 * texto de condicionantes/uso_indicado, não no enum) · < 2,0 não apta
 * (se desempenho ruim comprovado) ou inconclusiva.
 */
export function converterNotaParaStatusTecnico(
  nota: number,
  ctx: ContextoConversaoStatus = {}
): StatusTecnico {
  if (ctx.ausenciaDadoEssencial) return "inconclusiva_para_pavimento";
  if (nota >= 4.0) return "apta_para_pavimento";
  if (nota >= 2.0) return "apta_com_condicionantes";
  return ctx.desempenhoRuimComprovado ? "nao_apta_para_pavimento" : "inconclusiva_para_pavimento";
}

// ----------------------------------------------------------------------------
// Teto de heterogeneidade de CBR (Estrata v101)
// ----------------------------------------------------------------------------

/** Hierarquia estrutural das faixas de CBR — maior = melhor. */
const RANK_USO_CBR: Readonly<Record<UsoSugeridoCbr, number>> = {
  sub_base: 3,
  reforco: 2,
  subleito: 1,
  insuficiente: 0,
};

/**
 * Teto de heterogeneidade: quando o CBR MÍNIMO da jazida cai em faixa pior
 * que a do CBR MÉDIO (material heterogêneo), a nota é capada ao limite
 * superior da faixa 6-status imediatamente inferior à atual — demove no
 * máximo UMA faixa (caso Estrata J396: 4,2 → 3,4).
 *
 * Nota fora de toda faixa ou já na última faixa (inviável) retorna inalterada.
 */
export function aplicarTetoHeterogeneidade(
  nota: number,
  cbrMedioPct: number,
  cbrMinimoPct: number
): number {
  const faixaMin = RANK_USO_CBR[usoSugeridoPorCbr(cbrMinimoPct)];
  const faixaMedio = RANK_USO_CBR[usoSugeridoPorCbr(cbrMedioPct)];
  if (faixaMin >= faixaMedio) return nota;

  const idx = FAIXAS_STATUS_ESTRATA.findIndex((f) => nota >= f.notaMin && nota <= f.notaMax);
  if (idx === -1 || idx === FAIXAS_STATUS_ESTRATA.length - 1) return nota;

  return Math.min(nota, FAIXAS_STATUS_ESTRATA[idx + 1].notaMax);
}

// ----------------------------------------------------------------------------
// Mapeamento de ações: revisão IN (7) → Estrata (10)
// ----------------------------------------------------------------------------

/** Ações emitidas pela revisão da IN (REVISÃO). */
export type AcaoRevisao =
  | "liberar"
  | "complementar_ensaios"
  | "revisar_documentos"
  | "dosar_mistura"
  | "descartar"
  | "restringir_camada"
  | "reclassificar";

/**
 * De-para verbatim da v108. `restringir_camada` mapeia para
 * `liberar_estudo_pavimento` porque a restrição de camada vive em
 * `uso_indicado`/condicionantes, não na ação.
 */
export const ACAO_REVISAO_PARA_ACAO: Readonly<Record<AcaoRevisao, AcaoRecomendada>> = {
  liberar: "liberar_estudo_pavimento",
  complementar_ensaios: "complementar_ensaios",
  revisar_documentos: "revisar_documentacao",
  dosar_mistura: "estudar_mistura_tratamento",
  descartar: "descartar_pavimento",
  restringir_camada: "liberar_estudo_pavimento",
  reclassificar: "depurar_revisoes",
};

// ----------------------------------------------------------------------------
// Referência de calibração (Estrata, erro médio do teto de conferência)
// ----------------------------------------------------------------------------

/**
 * Erro médio observado pela Estrata ao validar o teto de conferência do
 * NAO_AVALIADO — referência para calibrar o motor (T-120), não regra ativa.
 */
export const ERRO_MEDIO_TETO_CONFERENCIA = {
  itens17: 0.8,
  itens28SemTeto: 1.37,
  itens28ComTeto: 0.73,
} as const;
