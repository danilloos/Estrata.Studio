import { z } from "@/lib/zod";
import type { EtapaInvestigacao } from "@/lib/domain/jazida_catalogo";
import {
  isItemKey,
  type AcaoRecomendada,
  type ConclusaoViabilidade,
  type Confianca,
  type JazidaItemKey,
  type StatusEvidencia,
  type StatusTecnico,
  type UsoIndicado,
} from "@/lib/domain/jazida_catalogo";
import type { NotaDetalhe, SugestaoAutomatica } from "@/lib/domain/jazida_viabilidade/tipos";
import { PONTO_ETAPAS, type PontoEtapa } from "@/lib/jazida/schema";

/**
 * Ciclo de vida da jazida (T-122a) — tramitação das 4 etapas de investigação
 * do procedimento de investigação de jazidas, sobre a tabela `jazida_etapa` da mig 0063.
 *
 * Espelha `SPECS-Pavicycle.studio.md §Jazidas §3`.
 *
 * Domínio próprio (não estendeu `lib/jazida/`): aquele módulo já passa de 470
 * linhas de queries e trata do CADASTRO da jazida; ciclo de vida é outra
 * unidade de mudança (etapas/evidências/NCs, mig 0063 vs 0042).
 *
 * Reuso deliberado, não redefinição (SEC-2 §1): a chave de etapa
 * (`etapa_1..etapa_4`) e seus rótulos já existem em `lib/jazida/schema.ts`
 * como `PONTO_ETAPAS`/`PONTO_ETAPA_LABEL` — `jazida_etapa.etapa` usa
 * exatamente a mesma enum que `ponto_coleta.etapa` (comentário da mig 0063).
 */

export const ETAPA_STATUS = ["em_andamento", "concluida"] as const;
export type EtapaStatus = (typeof ETAPA_STATUS)[number];

export const ETAPA_STATUS_LABEL: Readonly<Record<EtapaStatus, string>> = Object.freeze({
  em_andamento: "Em andamento",
  concluida: "Concluída",
});

export const ETAPA_ORIGENS = ["campo", "importacao"] as const;
export type EtapaOrigem = (typeof ETAPA_ORIGENS)[number];

/**
 * Converte a chave textual do banco (`etapa_2`) para o número que o catálogo
 * de checklists usa (`2`). As duas representações existem por motivo: o CHECK
 * da mig 0063 herdou o texto de `ponto_coleta` (mig 0042), e o catálogo T-119
 * indexa por número.
 */
export function etapaParaNumero(etapa: PontoEtapa): EtapaInvestigacao {
  return Number(etapa.slice("etapa_".length)) as EtapaInvestigacao;
}

// ---------------------------------------------------------------------------
// Linhas do banco
// ---------------------------------------------------------------------------

export interface JazidaEtapaRow {
  id: string;
  jazida_id: string;
  etapa: PontoEtapa;
  revisao: number;
  ativa: boolean;
  status: EtapaStatus;
  data_inicio: string | null;
  data_conclusao: string | null;
  responsavel: string | null;
  origem_dado: EtapaOrigem;
  liberado_por: string | null;
  liberada_em: string | null;
  observacao: string | null;
}

/** Status de evidência por `item_key`, insumo do checklist derivado. */
export interface EvidenciaStatusRow {
  item_key: string;
  status: string;
}

// ---------------------------------------------------------------------------
// Form da etapa
// ---------------------------------------------------------------------------

/**
 * Campo de data opcional: input `type="date"` vazio chega como `""`, não
 * `undefined` — armadilha já paga no T-107/T-151 (`.optional()` sozinho não
 * cobre). `z.preprocess` normaliza antes de validar.
 */
const dataOpcional = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.string().date().nullable().optional()
);

const textoOpcional = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.string().max(2000).nullable().optional()
);

export const ETAPA_FORM_SCHEMA = z
  .object({
    jazida_id: z.string().guid("Jazida inválida."),
    etapa: z.enum(PONTO_ETAPAS),
    status: z.enum(ETAPA_STATUS).default("em_andamento"),
    data_inicio: dataOpcional,
    data_conclusao: dataOpcional,
    observacao: textoOpcional,
  })
  .refine(
    (v) => !(v.data_inicio && v.data_conclusao) || v.data_conclusao >= v.data_inicio,
    { message: "Conclusão não pode ser anterior ao início.", path: ["data_conclusao"] }
  )
  .refine((v) => v.status !== "concluida" || Boolean(v.data_conclusao), {
    message: "Etapa concluída exige data de conclusão.",
    path: ["data_conclusao"],
  });

export type EtapaFormValues = z.infer<typeof ETAPA_FORM_SCHEMA>;

export interface EtapaInsertPayload {
  jazida_id: string;
  etapa: PontoEtapa;
  status: EtapaStatus;
  data_inicio: string | null;
  data_conclusao: string | null;
  observacao: string | null;
}

export function buildEtapaPayload(values: EtapaFormValues): EtapaInsertPayload {
  return {
    jazida_id: values.jazida_id,
    etapa: values.etapa,
    status: values.status,
    data_inicio: values.data_inicio ?? null,
    data_conclusao: values.data_conclusao ?? null,
    observacao: values.observacao ?? null,
  };
}

// ---------------------------------------------------------------------------
// Matriz de evidências (T-122b) — sobre `jazida_evidencia`, mig 0063
// ---------------------------------------------------------------------------

export const EVIDENCIA_ORIGENS = ["campo", "importacao", "automatico"] as const;
export type EvidenciaOrigem = (typeof EVIDENCIA_ORIGENS)[number];

/** Espelha o CHECK da mig 0063 — mesmos 6 valores de `StatusEvidencia`, mas
 * declarado aqui como tupla literal porque `z.enum` exige tupla, e o
 * catálogo T-119 exporta `readonly StatusEvidencia[]` (array, não tupla). */
export const STATUS_EVIDENCIA_FORM = [
  "ok",
  "parcial",
  "ausente",
  "conflitante",
  "nao_aplicavel",
  "nao_avaliado",
] as const satisfies readonly StatusEvidencia[];

/** Linha completa (T-122a só lia `item_key`/`status` pro checklist). */
export interface JazidaEvidenciaRow {
  id: string;
  jazida_id: string;
  item_key: JazidaItemKey;
  status: StatusEvidencia;
  origem_status: EvidenciaOrigem;
  rastreabilidade: string | null;
  observacao: string | null;
}

export const EVIDENCIA_FORM_SCHEMA = z.object({
  jazida_id: z.string().guid("Jazida inválida."),
  item_key: z.string().refine(isItemKey, "Item de evidência desconhecido."),
  status: z.enum(STATUS_EVIDENCIA_FORM),
  rastreabilidade: textoOpcional,
  observacao: textoOpcional,
});

export type EvidenciaFormValues = z.infer<typeof EVIDENCIA_FORM_SCHEMA>;

export interface EvidenciaUpsertPayload {
  jazida_id: string;
  item_key: string;
  status: StatusEvidencia;
  rastreabilidade: string | null;
  observacao: string | null;
}

export function buildEvidenciaPayload(values: EvidenciaFormValues): EvidenciaUpsertPayload {
  return {
    jazida_id: values.jazida_id,
    item_key: values.item_key,
    status: values.status,
    rastreabilidade: values.rastreabilidade ?? null,
    observacao: values.observacao ?? null,
  };
}

// ---------------------------------------------------------------------------
// Não conformidades (T-122b) — sobre `jazida_nc`, mig 0063
// ---------------------------------------------------------------------------

export const NC_SEVERIDADES = ["critica", "maior", "menor", "informativa"] as const;
export type NcSeveridade = (typeof NC_SEVERIDADES)[number];

export const NC_SEVERIDADE_LABEL: Readonly<Record<NcSeveridade, string>> = Object.freeze({
  critica: "Crítica",
  maior: "Maior",
  menor: "Menor",
  informativa: "Informativa",
});

export const NC_STATUS = ["aberta", "justificada", "resolvida"] as const;
export type NcStatus = (typeof NC_STATUS)[number];

export const NC_STATUS_LABEL: Readonly<Record<NcStatus, string>> = Object.freeze({
  aberta: "Aberta",
  justificada: "Justificada",
  resolvida: "Resolvida",
});

export interface JazidaNcRow {
  id: string;
  jazida_id: string;
  severidade: NcSeveridade;
  item_key: string | null;
  descricao: string;
  status: NcStatus;
  justificativa: string | null;
  rastreabilidade: string | null;
}

const itemKeyOpcional = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.string().refine((v) => v === null || isItemKey(v), "Item de evidência desconhecido.").nullable().optional()
);

export const NC_FORM_SCHEMA = z
  .object({
    jazida_id: z.string().guid("Jazida inválida."),
    severidade: z.enum(NC_SEVERIDADES),
    item_key: itemKeyOpcional,
    descricao: z.string().trim().min(1, "Descrição obrigatória.").max(2000),
    status: z.enum(NC_STATUS).default("aberta"),
    justificativa: textoOpcional,
    rastreabilidade: textoOpcional,
  })
  .refine((v) => v.status !== "justificada" || Boolean(v.justificativa), {
    message: "NC justificada exige justificativa.",
    path: ["justificativa"],
  });

export type NcFormValues = z.infer<typeof NC_FORM_SCHEMA>;

export interface NcInsertPayload {
  jazida_id: string;
  severidade: NcSeveridade;
  item_key: string | null;
  descricao: string;
  status: NcStatus;
  justificativa: string | null;
  rastreabilidade: string | null;
}

export function buildNcPayload(values: NcFormValues): NcInsertPayload {
  return {
    jazida_id: values.jazida_id,
    severidade: values.severidade,
    item_key: values.item_key ?? null,
    descricao: values.descricao,
    status: values.status,
    justificativa: values.justificativa ?? null,
    rastreabilidade: values.rastreabilidade ?? null,
  };
}

// ---------------------------------------------------------------------------
// Análise de viabilidade (T-123) — sobre `jazida_analise`, mig 0063
// ---------------------------------------------------------------------------

/** Linha ativa de `jazida_analise` (1 por jazida — índice único parcial). */
export interface JazidaAnaliseRow {
  id: string;
  jazida_id: string;
  revisao: number;
  nota: number | null;
  nota_detalhe: NotaDetalhe | null;
  conclusao_viabilidade: ConclusaoViabilidade;
  status_tecnico: StatusTecnico | null;
  confianca: Confianca | null;
  uso_indicado: UsoIndicado | null;
  acao_recomendada: AcaoRecomendada | null;
  ins_ref: string | null;
  sugestao_automatica: SugestaoAutomatica | null;
  parecer: string | null;
  validado_por: string | null;
  validado_em: string | null;
}

const CONCLUSOES: readonly [ConclusaoViabilidade, ...ConclusaoViabilidade[]] = [
  "viavel",
  "viavel_com_restricoes",
  "inviavel",
  "inconclusiva",
];
const STATUS_TECNICOS: readonly [StatusTecnico, ...StatusTecnico[]] = [
  "apta_para_pavimento",
  "apta_com_condicionantes",
  "nao_apta_para_pavimento",
  "inconclusiva_para_pavimento",
];
const CONFIANCAS: readonly [Confianca, ...Confianca[]] = ["alta", "media", "baixa"];
const USOS_INDICADOS: readonly [UsoIndicado, ...UsoIndicado[]] = [
  "subleito",
  "reforco",
  "sub_base",
  "base",
  "estabilizada",
  "mistura",
  "uso_nao_estrutural",
  "sem_indicacao",
];
const ACOES_RECOMENDADAS: readonly [AcaoRecomendada, ...AcaoRecomendada[]] = [
  "liberar_estudo_pavimento",
  "complementar_ensaios",
  "complementar_topografia",
  "revisar_documentacao",
  "depurar_revisoes",
  "avaliar_restricao_ambiental",
  "avaliar_acesso_logistica",
  "estudar_mistura_tratamento",
  "solicitar_ocr_conversao",
  "descartar_pavimento",
];

/**
 * Form de nova revisão da análise. O motor T-120 (`calcularViabilidade`,
 * puro) roda no CLIENT antes do submit e pré-preenche estes campos —
 * o humano pode aceitar ou sobrescrever qualquer um antes de salvar
 * (requisito do domínio: "sugestão automática, validação humana
 * obrigatória" — parecer final é sempre humano, nunca grava sem passar
 * por este form).
 */
export const ANALISE_FORM_SCHEMA = z.object({
  jazida_id: z.string().guid("Jazida inválida."),
  nota: z.coerce.number().min(0).max(5),
  conclusao_viabilidade: z.enum(CONCLUSOES),
  status_tecnico: z.enum(STATUS_TECNICOS),
  confianca: z.enum(CONFIANCAS),
  uso_indicado: z.enum(USOS_INDICADOS),
  acao_recomendada: z.enum(ACOES_RECOMENDADAS),
  ins_ref: textoOpcional,
  parecer: z.string().trim().min(1, "Parecer obrigatório — validação humana não pode ficar em branco.").max(4000),
});

export type AnaliseFormValues = z.infer<typeof ANALISE_FORM_SCHEMA>;

export interface AnaliseInsertPayload {
  jazida_id: string;
  nota: number;
  nota_detalhe: NotaDetalhe | null;
  conclusao_viabilidade: ConclusaoViabilidade;
  status_tecnico: StatusTecnico;
  confianca: Confianca;
  uso_indicado: UsoIndicado;
  acao_recomendada: AcaoRecomendada;
  ins_ref: string | null;
  sugestao_automatica: SugestaoAutomatica | null;
  parecer: string;
}

/**
 * `notaDetalhe`/`sugestaoAutomatica` não vêm do form (o usuário não edita
 * jsonb à mão) — chegam à parte, do resultado do motor que rodou no client
 * antes do submit, e são anexados aqui como memória de cálculo auditável.
 */
export function buildAnalisePayload(
  values: AnaliseFormValues,
  notaDetalhe: NotaDetalhe | null,
  sugestaoAutomatica: SugestaoAutomatica | null
): AnaliseInsertPayload {
  return {
    jazida_id: values.jazida_id,
    nota: values.nota,
    nota_detalhe: notaDetalhe,
    conclusao_viabilidade: values.conclusao_viabilidade,
    status_tecnico: values.status_tecnico,
    confianca: values.confianca,
    uso_indicado: values.uso_indicado,
    acao_recomendada: values.acao_recomendada,
    ins_ref: values.ins_ref ?? null,
    sugestao_automatica: sugestaoAutomatica,
    parecer: values.parecer,
  };
}

// ---------------------------------------------------------------------------
// Dashboard gerencial (T-124) — join em memória de `jazida` + análise ativa
// + etapa mais avançada. Não é 1:1 com nenhuma tabela — projeção pro mapa/
// tabela decisória, montada em `listJazidasDashboard`.
// ---------------------------------------------------------------------------

export interface JazidaDashboardRow {
  id: string;
  codigo: string;
  nome_curto: string;
  municipio: string | null;
  uf: string | null;
  rodovia: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Etapa mais avançada com linha ativa em `jazida_etapa`; `null` = nenhuma iniciada. */
  etapa_atual: PontoEtapa | null;
  nota: number | null;
  conclusao_viabilidade: ConclusaoViabilidade | null;
  status_tecnico: StatusTecnico | null;
  acao_recomendada: AcaoRecomendada | null;
}
