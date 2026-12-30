import { z, msgTipo } from "@/lib/zod";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import {
  MOTIVO_APLICACAO_LABEL,
  MOTIVOS_APLICACAO,
  PERIODO_MEDICAO_STATUS_LABEL,
  isMotivoAplicacao,
  isPeriodoMedicaoStatus,
  type MotivoAplicacao,
  type TrechoFaixa,
  type TrechoPista,
  type TrechoSentido,
} from "../status";
import { isIsoDate } from "@/lib/domain/format";
import { formatArea } from "../format";
import { TRECHO_BASE_FIELDS, trechoKmRefine } from "../schema";

/**
 * Ajuda da lista de lotes vazia (formulário de aplicação e assistente do celular). Descreve a regra da lista, que não
 * mudou: só lote DESTA obra, já usinado (fora de rascunho); o lote aberto na usina, ainda sem obra, não entra.
 */
export const AJUDA_SEM_LOTE =
  "Nenhum lote disponível: só aparecem lotes desta obra já usinados (fora de rascunho). Lote aberto na usina e ainda sem obra não entra aqui; registre sem vínculo ou peça ao gestor para ligar o lote.";

/**
 * Schema de Aplicação CBUQ (T-28 + T-32 + T-66) — fatia 4 do T-53.
 *
 * Fecha a vertical slice do sub-domínio ao lado de `aplicacao/queries.ts`
 * (fatia 1), no formato `queries.ts`/`schema.ts` que o CLAUDE.md §SEC-2 pede.
 * A base compartilhada (`TRECHO_BASE_FIELDS`, `trechoKmRefine`)
 * continua em `../schema.ts`.
 */

import { motivoAplicacaoToBadgeStatus } from "../status";
export { motivoAplicacaoToBadgeStatus };

// ----------------------------------------------------------------------------
// T-28 form schema — APLICACAO_FORM_SCHEMA
// ----------------------------------------------------------------------------

/**
 * Schema do form de Aplicação CBUQ (T-28).
 *
 * Campos herdados de TRECHO_BASE_FIELDS + campos específicos da aplicação:
 *   - lote_id?         — opcional (aplicação pode não ter lote vinculado)
 *   - usina_id?        — opcional (filtro por usina T-28)
 *   - data_aplicacao   — date (YYYY-MM-DD)
 *   - motivo_aplicacao — 3 valores (spec T-28 verbal user)
 *   - espessura_mm     — > 0
 *   - area_m2          — > 0
 *   - quantidade_t     — > 0
 *   - temperatura_c?   — opcional (campo pode não ter sido medido)
 *   - observacao?      — opcional
 */
export const APLICACAO_FORM_SCHEMA = TRECHO_BASE_FIELDS.extend({
  lote_id: z
    .string()
    .trim()
    .guid("Lote inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  usina_id: z
    .string()
    .trim()
    .guid("Usina inválida")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  // T-272 F8: período de medição da aplicação. Vazio = o banco liga sozinho (mês com 1 período) ou deixa sem período.
  periodo_medicao_id: z
    .string()
    .trim()
    .guid("Período inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  data_aplicacao: z
    .string()
    .trim()
    .min(1, "Data de aplicação é obrigatória")
    .refine(isIsoDate, "Use o formato AAAA-MM-DD"),
  motivo_aplicacao: z
    .string()
    .trim()
    .min(1, "Motivo da aplicação é obrigatório")
    .refine(isMotivoAplicacao, "Motivo inválido"),
  espessura_mm: z
    .number({ error: msgTipo("Espessura deve ser numérica", "Espessura é obrigatória") })
    .positive("Espessura deve ser > 0")
    .max(1000, "Espessura máxima: 1000 mm"),
  area_m2: z
    .number({ error: msgTipo("Área deve ser numérica", "Área é obrigatória") })
    .positive("Área deve ser > 0")
    .max(1_000_000, "Área máxima: 1.000.000 m²"),
  quantidade_t: z
    .number({ error: msgTipo("Quantidade deve ser numérica", "Quantidade é obrigatória") })
    .positive("Quantidade deve ser > 0")
    .max(100_000, "Quantidade máxima: 100.000 t"),
  temperatura_c: z
    .number({ error: msgTipo("Temperatura deve ser numérica") })
    .min(-50, "Temperatura mínima: -50 °C")
    .max(200, "Temperatura máxima: 200 °C")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  observacao: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
}).refine(trechoKmRefine, {
  message: "KM final deve ser maior ou igual ao inicial",
  path: ["km_final"],
});

export type AplicacaoFormValues = z.infer<typeof APLICACAO_FORM_SCHEMA>;

/**
 * Payload de insert para `aplicacao_cbuq`.
 *
 * `trecho_id` vem do primeiro insert (em queries.createAplicacao).
 * `tenant_id`/`obra_id`/`criado_por` injetados pelo caller.
 */
/** T-250 6b: área lida do banco; nulo (aplicação aberta pela descarga) fica nulo, nunca 0. */
export function areaOuEmAberto(v: unknown): number | null {
  return v === null || v === undefined ? null : Number(v);
}

export interface AplicacaoInsertPayload {
  trecho_id: string;
  lote_id: string | null;
  usina_id: string | null;
  /** T-272 F8: período escolhido; nulo = o banco decide. */
  periodo_medicao_id?: string | null;
  data_aplicacao: string;
  motivo_aplicacao: MotivoAplicacao;
  espessura_mm: number;
  area_m2: number;
  quantidade_t: number;
  temperatura_c: number | null;
  observacao: string | null;
  obra_id: string;
}

// ----------------------------------------------------------------------------
// T-272 F8 — período de medição da aplicação
// ----------------------------------------------------------------------------

/**
 * Status de "aplicação aberta" (impede fechar o período). Paridade com a lista da migration 0174:
 * `lib/__tests__/aplicacao_periodo_paridade_sql.test.ts`.
 */
export const APLICACAO_STATUS_ABERTA = ["rascunho", "em_execucao"] as const;

/** Frases ao usuário por classe de erro do período (mesmas no pré-teste, na ação e no banco). */
export const MENSAGENS_PERIODO_APLICACAO = {
  periodo_nao_aberto:
    "O período de medição deste mês não está aberto, então a aplicação não foi salva. Peça ao gestor para reabrir o período.",
  periodo_com_aplicacao_aberta:
    "Este período tem aplicação sem área informada. Informe a área dela antes de fechar o período.",
  periodo_a_escolher:
    "Este mês tem mais de um período de medição. Escolha o período da aplicação.",
} as const;

/** O mínimo de um período para a escolha no formulário e para a regra de candidatos. */
export interface PeriodoOpcao {
  id: string;
  /** YYYY-MM-DD (dia 1 por convenção; só o mês conta). */
  mes_referencia: string;
  numero: number;
  status: string;
}

/**
 * Períodos que podem receber a aplicação: mesmo mês da data (pela string) e status diferente de `cancelado`.
 * Mesmas regras do SQL (`fn_aplicacao_resolver_periodo`).
 */
export function periodosCandidatos(periodos: readonly PeriodoOpcao[], data: string): PeriodoOpcao[] {
  const mes = data.slice(0, 7);
  if (mes.length < 7) return [];
  return periodos.filter((p) => p.status !== "cancelado" && p.mes_referencia.slice(0, 7) === mes);
}

/** Rótulo do período no formulário e na listagem: "11/2026 · nº 1 · Aberto". */
export function rotuloPeriodo(p: PeriodoOpcao): string {
  const [ano, mes] = p.mes_referencia.split("-");
  const situacao = isPeriodoMedicaoStatus(p.status) ? PERIODO_MEDICAO_STATUS_LABEL[p.status] : p.status;
  return `${mes}/${ano} · nº ${p.numero} · ${situacao}`;
}

/**
 * Decide, antes de criar o trecho, se a aplicação pode seguir. Evita trecho órfão quando o banco ia recusar.
 * `{ periodoId }`: segue (nulo = o banco liga sozinho ou fica sem período). `{ erro }`: recusa.
 */
export function resolverPeriodoAplicacao(
  periodos: readonly PeriodoOpcao[],
  data: string,
  escolhido: string | null | undefined
): { periodoId: string | null } | { erro: string } {
  const candidatos = periodosCandidatos(periodos, data);
  if (candidatos.length === 0) return { periodoId: null };
  if (candidatos.length === 1) {
    return candidatos[0].status === "aberto"
      ? { periodoId: null }
      : { erro: MENSAGENS_PERIODO_APLICACAO.periodo_nao_aberto };
  }
  if (!escolhido) return { erro: MENSAGENS_PERIODO_APLICACAO.periodo_a_escolher };
  const alvo = candidatos.find((p) => p.id === escolhido);
  if (!alvo) return { erro: MENSAGENS_PERIODO_APLICACAO.periodo_a_escolher };
  return alvo.status === "aberto"
    ? { periodoId: alvo.id }
    : { erro: MENSAGENS_PERIODO_APLICACAO.periodo_nao_aberto };
}


/**
 * Constrói payload para insert em `aplicacao_cbuq`.
 *
 * `trechoId` vem do insert anterior (em queries.createAplicacao).
 */
export function buildAplicacaoInsert(
  values: AplicacaoFormValues,
  trechoId: string,
  obraId: string
): AplicacaoInsertPayload {
  return {
    trecho_id: trechoId,
    lote_id: values.lote_id ?? null,
    usina_id: values.usina_id ?? null,
    periodo_medicao_id: values.periodo_medicao_id ?? null,
    data_aplicacao: values.data_aplicacao,
    motivo_aplicacao: values.motivo_aplicacao,
    espessura_mm: values.espessura_mm,
    area_m2: values.area_m2,
    quantidade_t: values.quantidade_t,
    temperatura_c: values.temperatura_c ?? null,
    observacao: values.observacao ?? null,
    obra_id: obraId,
  };
}

// ----------------------------------------------------------------------------
// Tipos de leitura (queries → UI)
// ----------------------------------------------------------------------------

/**
 * Row de aplicação CBUQ retornada pela listagem T-28.
 *
 * JOIN implícito:
 *   - trecho (rodovia, km_*, sentido, pista, faixa)
 *   - lote_usinagem (ticket — opcional, via lote_id)
 *   - usina (nome — opcional, via usina_id)
 *
 * `latitude`/`longitude` extraídos do `trecho.geom` via ST_Y/ST_X no SELECT.
 */
export interface AplicacaoListRow {
  id: string;
  data_aplicacao: string;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: TrechoSentido;
  pista: TrechoPista;
  /** Nulo quando o trecho não tem faixa (pontual): a consulta não inventa uma. */
  faixa: TrechoFaixa | null;
  latitude: number;
  longitude: number;
  motivo_aplicacao: MotivoAplicacao;
  espessura_mm: number;
  /** T-250 6b: nulo = aplicação aberta pela descarga ainda sem área ("em aberto"). */
  area_m2: number | null;
  quantidade_t: number;
  temperatura_c: number | null;
  observacao: string | null;
  lote_id: string | null;
  lote_ticket: string | null;
  usina_id: string | null;
  usina_nome: string | null;
  /** T-272 F8: período de medição ligado; nulo = "sem período". */
  periodo: { id: string; numero: number; mes_referencia: string } | null;
  trecho_id: string;
  criado_em: string;
}

/**
 * Row de produção por etapa retornada pela listagem T-29 (por período).
 */
// ----------------------------------------------------------------------------
// KPIs
// ----------------------------------------------------------------------------

/**
 * KPIs do header T-28 (topo da página /aplicacoes).
 */
export interface AplicacaoKpis {
  total_aplicacoes: number;
  /** T-250 6d: soma só das aplicações com área (as abertas pela descarga ficam de fora). */
  area_total_m2: number;
  massa_total_t: number;
  espessura_media_mm: number;
  /** T-250 6d: aplicações abertas pela descarga ainda sem área. */
  aplicacoes_em_aberto: number;
}

export const APLICACAO_KPIS_ZERO: AplicacaoKpis = {
  total_aplicacoes: 0,
  area_total_m2: 0,
  massa_total_t: 0,
  espessura_media_mm: 0,
  aplicacoes_em_aberto: 0,
};

/**
 * T-250 6d: KPI "Área total" — o total só das fechadas; com aplicação em aberto, indica quantas (nunca soma
 * zero como se fosse medido).
 */
export function rotuloAreaTotal(k: AplicacaoKpis): string {
  if (k.aplicacoes_em_aberto <= 0) return formatArea(k.area_total_m2);
  if (k.area_total_m2 <= 0) return `— (${k.aplicacoes_em_aberto} em aberto)`;
  return `${formatArea(k.area_total_m2)} + ${k.aplicacoes_em_aberto} em aberto`;
}

/**
 * KPIs do header T-29 (topo da página /producao/[periodoId]).
 *
 * `quantidade_total` é agregado por unidade (não faz sentido somar m³ com t).
 */
// ----------------------------------------------------------------------------
// Filtros T-28 (URL searchParams)
// ----------------------------------------------------------------------------

/**
 * Filtros do T-28 via URL searchParams.
 *
 * Convenção: todos opcionais; null = "sem filtro". Valores vindos do URL são
 * sempre strings (ou ausentes) — `parseAplicacaoFilters` normaliza.
 */
export interface AplicacaoFilters {
  dataInicio: string | null;
  dataFim: string | null;
  usinaId: string | null;
  motivo: MotivoAplicacao | null;
}

/**
 * Parseia searchParams (Record<string, string | string[] | undefined>) para
 * `AplicacaoFilters`. Rejeita silenciosamente valores inválidos (data fora
 * de formato, motivo fora do enum, usinaId fora do padrão UUID).
 */
export function parseAplicacaoFilters(
  searchParams: Record<string, string | string[] | undefined>
): AplicacaoFilters {
  const get = (key: string): string | null => {
    const v = searchParams[key];
    if (Array.isArray(v)) return v[0] ?? null;
    return v ?? null;
  };

  const dataInicioRaw = get("dataInicio");
  const dataFimRaw = get("dataFim");
  const usinaId = get("usinaId");
  const motivoRaw = get("motivo");

  return {
    dataInicio: dataInicioRaw && isIsoDate(dataInicioRaw) ? dataInicioRaw : null,
    dataFim: dataFimRaw && isIsoDate(dataFimRaw) ? dataFimRaw : null,
    usinaId:
      usinaId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(usinaId)
        ? usinaId
        : null,
    motivo: motivoRaw && isMotivoAplicacao(motivoRaw) ? motivoRaw : null,
  };
}

// ----------------------------------------------------------------------------
// Filtros T-28 (SegmentedControl por motivo)
// ----------------------------------------------------------------------------

export const MOTIVO_APLICACAO_FILTER_VALUES = [
  "todos",
  ...MOTIVOS_APLICACAO,
] as const;
export type MotivoAplicacaoFilterValue =
  (typeof MOTIVO_APLICACAO_FILTER_VALUES)[number];

export const MOTIVO_APLICACAO_FILTER_OPTIONS: {
  value: MotivoAplicacaoFilterValue;
  label: string;
}[] = [
  { value: "todos", label: "Todos" },
  ...MOTIVOS_APLICACAO.map((v) => ({
    value: v as MotivoAplicacaoFilterValue,
    label: MOTIVO_APLICACAO_LABEL[v],
  })),
];


/** Mapa MotivoAplicacao → StatusBadgeStatus (alias p/ componentes). */
export function aplicacaoToBadgeStatus(
  motivo: MotivoAplicacao
): StatusBadgeStatus {
  return motivoAplicacaoToBadgeStatus(motivo);
}

/** Mapa PeriodoMedicaoStatus → StatusBadgeStatus (alias p/ componentes). */
