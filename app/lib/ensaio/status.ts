/**
 * Helpers canônicos de status/enum do Ensaio (T-22 foundation).
 *
 * Autoridade: schema SQL em
 *   supabase/migrations/0006_fase_i_lab.sql (tabela `ensaio`)
 *   supabase/migrations/0011_introduce_obra.sql (retrofit obra_id)
 *
 * O enum do DB (migration 0006 + checks) é mais rico que o spec T-22 original:
 *   etapa    : 'usinagem' | 'aplicacao' | 'laboratorio'   (3 valores, não 2)
 *   parecer  : 'aprovado' | 'reprovado' | 'em_curso' | 'repetir' (4 valores, não 2)
 *   familia  : 'solos_agregados' | 'misturas_asfalticas' | 'ligantes' | 'concreto_portland' | 'geral'
 *   ref_tipo : 'lote' | 'rodovia_km' | 'projeto_dosagem' | 'ficha' | 'estudo_solo' | 'estudo_concreto' | 'ponto_coleta' | 'amostra' (FK lógica polimórfica)
 *
 * `parecer` é o campo que casa com `StatusBadgeStatus` (components/ui/StatusBadge):
 *   aprovado  → success
 *   reprovado → danger
 *   em_curso  → attention
 *   repetir   → neutral ("Repetir")
 *
 * Alinhamento StatusBadge (toBadgeStatus abaixo): `null` → "neutral" ("Sem parecer").
 *
 * Semântica operacional (spec Módulo 5 §2.1):
 *   aprovado  : ensaio concluído, resultado dentro da faixa normativa
 *   reprovado : resultado fora da faixa — NC (não-conformidade)
 *   em_curso  : ensaio iniciado, aguardando resultado final
 *   repetir   : ensaio precisa ser refeito (anomalia, erro de execução)
 *
 * `etapa` (spec T-23 / Módulo 5 §2.1):
 *   usinagem   : ensaio realizado na usina (teor de ligante, temperatura de mistura)
 *   aplicacao  : ensaio de campo na aplicação (compactação, densidade in-situ)
 *   laboratorio: ensaio laboratorial (Marshall, Rice, CBR, etc.) — T-29+
 *
 * `familia` (spec T-29 / T-34..T-38):
 *   solos_agregados, misturas_asfalticas, ligantes, concreto_portland, geral
 *   — geral = cross-família (temperatura, calibração, identificação corpo de prova)
 *
 * `ref_tipo` (spec Módulo 5 §2.1 — polimórfico):
 *   lote           → ref_id aponta para lote_usinagem.id (etapa=usinagem)
 *   rodovia_km     → ref_id é NULL; ref_label carrega "BR-116 km 423+500"
 *   projeto_dosagem→ ref_id aponta para projeto_dosagem.id (ensaios de dosagem)
 *   ficha          → ref_id aponta para ficha_en_saio.id (T-29+)
 *   ponto_coleta   → ref_id aponta para jazida.ponto_coleta.id (T-127)
 *   amostra        → ref_id aponta para jazida.amostra.id (T-127)
 *   sondagem_camada→ ref_id aponta para sondagem_camada.id (T-193; mig 0096)
 */

// ----------------------------------------------------------------------------
// Etapa
// ----------------------------------------------------------------------------

import { isOneOf } from "@/lib/domain/lista";

export type EnsaioEtapa = "usinagem" | "aplicacao" | "laboratorio";

/** Lista canônica — ordem do fluxo operacional (spec T-23 / SegmentedControl). */
export const ENSAIO_ETAPAS: readonly EnsaioEtapa[] = [
  "usinagem",
  "aplicacao",
  "laboratorio",
] as const;

export const ENSAIO_ETAPA_LABEL: Readonly<Record<EnsaioEtapa, string>> =
  Object.freeze({
    usinagem: "Usinagem",
    aplicacao: "Aplicação",
    laboratorio: "Laboratório",
  });

export function isEnsaioEtapa(value: string): value is EnsaioEtapa {
  return isOneOf(ENSAIO_ETAPAS, value);
}

// ----------------------------------------------------------------------------
// Família
// ----------------------------------------------------------------------------

export type EnsaioFamilia =
  | "solos_agregados"
  | "misturas_asfalticas"
  | "ligantes"
  | "concreto_portland"
  | "geral";

/** Ordem canônica — reflete a barra lateral do Laboratório (T-29+). */
export const ENSAIO_FAMILIAS: readonly EnsaioFamilia[] = [
  "solos_agregados",
  "misturas_asfalticas",
  "ligantes",
  "concreto_portland",
  "geral",
] as const;

export const ENSAIO_FAMILIA_LABEL: Readonly<Record<EnsaioFamilia, string>> =
  Object.freeze({
    solos_agregados: "Solos / Agregados",
    misturas_asfalticas: "Misturas Asfálticas",
    ligantes: "Ligantes",
    concreto_portland: "Concreto Portland",
    geral: "Geral",
  });

export function isEnsaioFamilia(value: string): value is EnsaioFamilia {
  return isOneOf(ENSAIO_FAMILIAS, value);
}

// ----------------------------------------------------------------------------
// ref_tipo (FK lógica polimórfica)
// ----------------------------------------------------------------------------

export type EnsaioRefTipo =
  | "lote"
  | "rodovia_km"
  | "projeto_dosagem"
  | "ficha"
  | "estudo_solo"
  | "estudo_concreto"
  | "ponto_coleta"
  | "amostra"
  | "sondagem_camada";

export const ENSAIO_REF_TIPOS: readonly EnsaioRefTipo[] = [
  "lote",
  "rodovia_km",
  "projeto_dosagem",
  "ficha",
  "estudo_solo",
  "estudo_concreto",
  "ponto_coleta",
  "amostra",
  "sondagem_camada",
] as const;

export const ENSAIO_REF_TIPO_LABEL: Readonly<Record<EnsaioRefTipo, string>> =
  Object.freeze({
    lote: "Lote de usinagem",
    rodovia_km: "Rodovia / KM",
    projeto_dosagem: "Projeto de dosagem",
    ficha: "Ficha de ensaio",
    // T-71: ambiente de Obra referencia o ambiente de Estudo.
    estudo_solo: "Estudo de solo",
    estudo_concreto: "Estudo de concreto",
    // T-127: ponte ensaio↔camada — ensaios de jazida referenciam ponto/amostra.
    ponto_coleta: "Ponto de coleta",
    amostra: "Amostra",
    // T-193: ponte ensaio↔camada — ensaio de laboratório de uma camada de sondagem.
    sondagem_camada: "Camada de sondagem",
  });

export function isEnsaioRefTipo(value: string): value is EnsaioRefTipo {
  return isOneOf(ENSAIO_REF_TIPOS, value);
}

// ----------------------------------------------------------------------------
// Parecer (mapeia direto para StatusBadge)
// ----------------------------------------------------------------------------

export type EnsaioParecer =
  | "aprovado"
  | "reprovado"
  | "em_curso"
  | "repetir";

/**
 * Ordem canônica para exibição em filtros/selects. `em_curso` primeiro entre
 * os não-aprovados porque representa trabalho em andamento (visibilidade
 * operacional); `reprovado` antes de `repetir` porque NC é mais grave que
 * "refazer".
 */
export const ENSAIO_PARECERES: readonly EnsaioParecer[] = [
  "aprovado",
  "em_curso",
  "reprovado",
  "repetir",
] as const;

export const ENSAIO_PARECER_LABEL: Readonly<Record<EnsaioParecer, string>> =
  Object.freeze({
    aprovado: "Aprovado",
    reprovado: "Reprovado",
    em_curso: "Em curso",
    repetir: "Repetir",
  });

export function isEnsaioParecer(value: string): value is EnsaioParecer {
  return isOneOf(ENSAIO_PARECERES, value);
}

// ----------------------------------------------------------------------------
// Filtros (SegmentedControl da listagem)
// ----------------------------------------------------------------------------

/**
 * Filtro de parecer para a listagem. `todos` é sempre o primeiro (default).
 * Espelha o padrão de lib/lote/schema.ts (LOTE_FILTER_VALUES) e lib/nfe.
 */
export const ENSAIO_PARECER_FILTER_VALUES = [
  "todos",
  ...ENSAIO_PARECERES,
] as const;
export type EnsaioParecerFilterValue =
  (typeof ENSAIO_PARECER_FILTER_VALUES)[number];

export const ENSAIO_PARECER_FILTER_OPTIONS: {
  value: EnsaioParecerFilterValue;
  label: string;
}[] = [
  { value: "todos", label: "Todos" },
  { value: "aprovado", label: "Aprovado" },
  { value: "em_curso", label: "Em curso" },
  { value: "reprovado", label: "Reprovado" },
  { value: "repetir", label: "Repetir" },
];

export function isEnsaioParecerFilterValue(
  v: string
): v is EnsaioParecerFilterValue {
  return v === "todos" || isEnsaioParecer(v);
}

/** Mesma utilidade do filtro de parecer, mas para etapa (Usinagem/Apl/Lab). */
export const ENSAIO_ETAPA_FILTER_VALUES = [
  "todos",
  ...ENSAIO_ETAPAS,
] as const;
export type EnsaioEtapaFilterValue =
  (typeof ENSAIO_ETAPA_FILTER_VALUES)[number];

export const ENSAIO_ETAPA_FILTER_OPTIONS: {
  value: EnsaioEtapaFilterValue;
  label: string;
}[] = [
  { value: "todos", label: "Todas" },
  { value: "usinagem", label: "Usinagem" },
  { value: "aplicacao", label: "Aplicação" },
  { value: "laboratorio", label: "Laboratório" },
];

export function isEnsaioEtapaFilterValue(
  v: string
): v is EnsaioEtapaFilterValue {
  return v === "todos" || isEnsaioEtapa(v);
}
