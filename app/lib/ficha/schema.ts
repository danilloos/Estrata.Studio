import { isConformidade, type ConformidadeFicha } from "@/lib/ficha/conformidade";
import { z } from "@/lib/zod";
import { hojeLocal, isIsoDate } from "@/lib/domain/format";
import { avaliarDataColeta } from "@/lib/domain/ficha_catalogo/_data_coleta";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import {
  FICHA_STATUSES,
  FICHA_PARECERES,
  isFichaStatus,
  isFichaParecer,
  fichaToBadgeStatus,
  type FichaStatus,
  type FichaParecer,
} from "./status";
import { isOneOf } from "@/lib/domain/lista";

/**
 * Schema Zod do Ficha de Ensaio (T-40.0).
 *
 * Autoridade: schema SQL em
 *   supabase/migrations/0006_fase_i_lab.sql (tabela ficha_en_saio)
 *   supabase/migrations/0011_introduce_obra.sql (obra_id retrofit)
 *   supabase/migrations/0017_fase_i_fichas.sql (excluido_em + RLS refine)
 *
 * 3 schemas:
 *   - FICHA_INSERT_SCHEMA     — validação de FormData antes do INSERT.
 *   - FICHA_STATUS_UPDATE_SCHEMA — transição de status (state machine).
 *   - buildFichaInsert(values, obraId) — monta payload p/ Supabase.
 *
 * Body jsonb (atributos + resultado_bruto) é validado pelo catálogo TS
 * (`lib/domain/ficha_catalogo/_helpers.ts#buildZodSchema`) quando o
 * `fe_code` está catalogado (FE17 em Wave 1); caso contrário, passa como
 * objeto livre (jsonb sem schema rígido — UI genérica).
 *
 * State machine (`FICHA_TRANSICOES`) e o check `exigeJustificativa` vivem
 * em `./status.ts` e são enforced server-side em `queries.ts` (defense in
 * depth: zod valida forma; queries valida semântica).
 *
 * Espelha padrão de `lib/trecho/schema.ts` (T-28+T-29 foundation).
 */

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

/** Regex FE## (2 dígitos). Espelha CHECK constraint `fe_code ~ '^FE[0-9]{2}$'`. */
export const FE_CODE_REGEX = /^FE[0-9]{2}$/;

/** 4 familias canônicas (espelha CHECK constraint em 0006). */
export const FICHA_FAMILIAS = [
  "solos_agregados",
  "ligantes",
  "misturas_asfalticas",
  "concreto_portland",
] as const;
export type FichaFamilia = (typeof FICHA_FAMILIAS)[number];

export const FICHA_FAMILIA_LABEL: Readonly<Record<FichaFamilia, string>> =
  Object.freeze({
    solos_agregados: "Solos e Agregados",
    ligantes: "Ligantes",
    misturas_asfalticas: "Misturas Asfálticas",
    concreto_portland: "Concreto Portland",
  });

export function isFichaFamilia(value: string): value is FichaFamilia {
  return isOneOf(FICHA_FAMILIAS, value);
}

/** HH:MM (24h) — espelha coluna `hora_ensaio time`. */
function isHoraMin(value: string): boolean {
  return /^\d{2}:\d{2}$/.test(value) && Number(value.slice(0, 2)) < 24;
}

// ----------------------------------------------------------------------------
// FICHA_INSERT_SCHEMA — form de criação
// ----------------------------------------------------------------------------

/**
 * Schema do form de criação de Ficha (T-40 UI).
 *
 * `atributos` e `resultado_bruto` são objects livres aqui (jsonb). Quando o
 * `fe_code` estiver catalogado (`isCatalogedDeep`), o caller aplica
 * `buildZodSchema(spec)` por cima para tipagem fina por campo. Aqui só
 * garantimos que é um objeto (não string, não array, não número).
 *
 * `tenant_id`/`criado_por` não estão no schema — injetados pelo caller
 * (`createFicha` em queries.ts) via JWT/auth.uid().
 *
 * `obra_id` também não está no schema — vem do cookie `pavicycle_obra_id`,
 * injetado pelo caller. Mantém o form desacoplado da obra ativa.
 *
 * Limites (espelham colunas SQL em 0006):
 *   - fe_code: texto FE## (regex)
 *   - familia: enum 4 valores
 *   - unidade/obra/contrato/estaca_km: text 1-200 chars
 *   - data_coleta/data_ensaio: ISO date
 *   - hora_ensaio: HH:MM (opcional)
 *   - atributos/resultado_bruto: jsonb (default {})
 */
export const FICHA_INSERT_SCHEMA = z.object({
  fe_code: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, "Código FE é obrigatório")
    .regex(FE_CODE_REGEX, "Código FE inválido (use formato FE##)"),

  familia: z
    .string()
    .trim()
    .min(1, "Família é obrigatória")
    .refine(isFichaFamilia, "Família inválida"),

  variante: z
    .string()
    .trim()
    .max(100, "Máximo 100 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),

  unidade: z
    .string()
    .trim()
    .min(1, "Unidade é obrigatória")
    .max(200, "Máximo 200 caracteres"),

  obra: z
    .string()
    .trim()
    .min(1, "Obra é obrigatória")
    .max(200, "Máximo 200 caracteres"),

  rodovia: z
    .string()
    .trim()
    .max(50, "Máximo 50 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),

  pista: z
    .string()
    .trim()
    .max(50, "Máximo 50 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),

  registro_num: z
    .string()
    .trim()
    .max(100, "Máximo 100 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),

  estaca_km: z
    .string()
    .trim()
    .min(1, "Estaca/KM é obrigatório")
    .max(100, "Máximo 100 caracteres"),

  faixa: z
    .string()
    .trim()
    .max(50, "Máximo 50 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),

  posicao: z
    .string()
    .trim()
    .max(100, "Máximo 100 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),

  hora_ensaio: z
    .string()
    .trim()
    .refine((v) => v === "" || isHoraMin(v), "Formato HH:MM")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),

  contrato: z
    .string()
    .trim()
    .min(1, "Contrato é obrigatório")
    .max(200, "Máximo 200 caracteres"),

  data_coleta: z
    .string()
    .trim()
    .min(1, "Data de coleta é obrigatória")
    .refine(isIsoDate, "Use o formato AAAA-MM-DD")
    // Depois de hoje (fuso da operação) é impossível; o alerta de data antiga fica na tela.
    .refine((v) => avaliarDataColeta(v, hojeLocal()).estado !== "bloqueio", "A data da coleta não pode ser depois de hoje."),

  data_ensaio: z
    .string()
    .trim()
    .min(1, "Data de ensaio é obrigatória")
    .refine(isIsoDate, "Use o formato AAAA-MM-DD"),

  // jsonb: aceita qualquer objeto. Tipagem fina por campo fica a cargo do
  // `buildZodSchema(spec)` quando fe_code estiver catalogado.
  atributos: z.record(z.string(), z.unknown()).default({}),
  resultado_bruto: z.record(z.string(), z.unknown()).default({}),

  // Contexto do funil (S2, 2026-08-24) — etapa da obra + comentário livre.
  etapa_obra_id: z
    .string()
    .trim()
    .guid("Etapa inválida")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  comentario_etapa: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),

  // Vinculações opcionais (FKs lógicas para ensaio/projeto_dosagem/lote)
  ensaio_id: z
    .string()
    .trim()
    .guid("Ensaio inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  projeto_dosagem_id: z
    .string()
    .trim()
    .guid("Projeto de dosagem inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  lote_usinagem_id: z
    .string()
    .trim()
    .guid("Lote inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  // Funil control-usina (recebimento, 2026-08-24) — NF-e de origem da carga.
  nfe_id: z
    .string()
    .trim()
    .guid("NF-e inválida")
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export type FichaInsertFormValues = z.infer<typeof FICHA_INSERT_SCHEMA>;

/**
 * Payload de insert para `ficha_en_saio`.
 *
 * `tenant_id`/`criado_por` são injetados pelo caller (queries.createFicha)
 * via JWT/cookie/auth.uid(). `status` defaults to 'rascunho' no DB.
 * `unique_id` é gerado pelo trigger BEFORE INSERT.
 */
export interface FichaInsertPayload {
  tenant_id: string;
  obra_id: string;
  fe_code: string;
  familia: FichaFamilia;
  variante: string | null;
  unidade: string;
  obra: string;
  rodovia: string | null;
  pista: string | null;
  registro_num: string | null;
  estaca_km: string;
  faixa: string | null;
  posicao: string | null;
  hora_ensaio: string | null;
  contrato: string;
  data_coleta: string;
  data_ensaio: string;
  atributos: Record<string, unknown>;
  resultado_bruto: Record<string, unknown>;
  etapa_obra_id: string | null;
  comentario_etapa: string | null;
  ensaio_id: string | null;
  projeto_dosagem_id: string | null;
  lote_usinagem_id: string | null;
  nfe_id: string | null;
  criado_por: string | null;
  /** Aplicativo de campo: a ficha nasce com o id do aparelho. Ausente nas do site. */
  id?: string;
  /** 0241: NC que pediu este ensaio de novo. Ausente na ficha comum. */
  repete_nc_id?: string;
  /** 0254: amostra colhida que será ensaiada. */
  amostra_campo_id?: string;
}

/**
 * Constrói payload para insert em `ficha_en_saio` a partir de valores
 * validados pelo schema + IDs de contexto (tenant, obra, usuário).
 *
 * Não executa INSERT — apenas monta o objeto. `queries.createFicha` faz
 * o INSERT via Supabase client.
 */
export function buildFichaInsert(
  values: FichaInsertFormValues,
  ctx: { tenantId: string; obraId: string; userId: string | null }
): FichaInsertPayload {
  return {
    tenant_id: ctx.tenantId,
    obra_id: ctx.obraId,
    fe_code: values.fe_code,
    familia: values.familia,
    variante: values.variante ?? null,
    unidade: values.unidade,
    obra: values.obra,
    rodovia: values.rodovia ?? null,
    pista: values.pista ?? null,
    registro_num: values.registro_num ?? null,
    estaca_km: values.estaca_km,
    faixa: values.faixa ?? null,
    posicao: values.posicao ?? null,
    hora_ensaio: values.hora_ensaio ?? null,
    contrato: values.contrato,
    data_coleta: values.data_coleta,
    data_ensaio: values.data_ensaio,
    atributos: values.atributos,
    resultado_bruto: values.resultado_bruto,
    etapa_obra_id: values.etapa_obra_id ?? null,
    comentario_etapa: values.comentario_etapa ?? null,
    ensaio_id: values.ensaio_id ?? null,
    projeto_dosagem_id: values.projeto_dosagem_id ?? null,
    lote_usinagem_id: values.lote_usinagem_id ?? null,
    nfe_id: values.nfe_id ?? null,
    criado_por: ctx.userId,
  };
}

// ----------------------------------------------------------------------------
// FICHA_STATUS_UPDATE_SCHEMA — state machine transition
// ----------------------------------------------------------------------------

/**
 * Schema do form de transição de status do `ficha_en_saio`.
 *
 *   - `fichaId`     — UUID da ficha (URL).
 *   - `novoStatus`  — destino (enum FichaStatus).
 *   - `justificativa` — opcional no zod; checagem semântica (exigida quando
 *     destino ∈ {descartado, reprovado, repetido}) é feita em
 *     `queries.updateFichaStatus` via `exigeJustificativaFicha(novoStatus)`.
 *   - `parecer`     — opcional (enum FichaParecer); preenchido quando
 *     destino é validado/reprovado/repetido.
 *
 * O check de "transição permitida pela state machine" também é server-side
 * (queries.updateFichaStatus via `podeTransitarFichaComRole`), não no zod —
 * mesma decisão de design que `PERIODO_STATUS_UPDATE_SCHEMA` (T-29.B).
 */
export const FICHA_STATUS_UPDATE_SCHEMA = z.object({
  fichaId: z.string().trim().guid("Ficha inválida"),

  novoStatus: z
    .string()
    .trim()
    .min(1, "Status é obrigatório")
    .refine(isFichaStatus, "Status de ficha inválido"),

  justificativa: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .optional()
    .or(z.literal("").transform(() => undefined)),

  parecer: z
    .string()
    .trim()
    .refine((v) => v === "" || isFichaParecer(v), "Parecer inválido")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
});

export type FichaStatusUpdateValues = z.infer<
  typeof FICHA_STATUS_UPDATE_SCHEMA
>;

// ----------------------------------------------------------------------------
// Tipos de leitura (queries → UI)
// ----------------------------------------------------------------------------

/**
 * Row de ficha retornada pela listagem T-40.
 *
 * Não há JOINs (todas as colunas necessárias estão em `ficha_en_saio`).
 * `badge_status` é pré-computado server-side via `fichaToBadgeStatus`.
 */
export interface FichaListRow {
  id: string;
  unique_id: string | null;
  /** T-92: código de exibição sequencial "PCS-000042" — texto principal na UI. */
  codigo_exibicao: string | null;
  fe_code: string;
  familia: FichaFamilia;
  variante: string | null;
  unidade: string;
  obra: string;
  /** 0227: obra da ficha (a lista do laboratório mostra o nome dela, da visão, e filtra por ela). */
  obra_id?: string;
  estaca_km: string;
  contrato: string;
  data_coleta: string;
  data_ensaio: string;
  status: FichaStatus;
  parecer: FichaParecer | null;
  versao: number;
  badge_status: StatusBadgeStatus;
  criado_em: string;
  /** T-234 */
  rodovia: string | null;
  conformidade: ConformidadeFicha;
}

/**
 * Detalhe de uma ficha (T-40 page /fichas/[id]).
 *
 * Inclui todos os campos do header + atributos/resultado_bruto (jsonb) +
 * IDs das vinculações (ensaio/projeto_dosagem/lote) + responsáveis.
 */
export interface FichaDetalheRow {
  /** 0254: amostra ensaiada, já em texto. Só a rota do laudo preenche. */
  amostra_laudo?: string;
  id: string;
  unique_id: string | null;
  /** T-92: código de exibição sequencial "PCS-000042" — texto principal na UI. */
  codigo_exibicao: string | null;
  fe_code: string;
  familia: FichaFamilia;
  variante: string | null;
  unidade: string;
  obra: string;
  rodovia: string | null;
  pista: string | null;
  registro_num: string | null;
  estaca_km: string;
  faixa: string | null;
  posicao: string | null;
  hora_ensaio: string | null;
  contrato: string;
  data_coleta: string;
  data_ensaio: string;
  atributos: Record<string, unknown>;
  resultado_bruto: Record<string, unknown>;
  resultado_calc: Record<string, unknown> | null;
  /** T-227 C29: `lim_*` usados no cálculo (foto na hora de calcular); o laudo recalcula as linhas com eles. */
  limites_aplicados?: Record<string, number> | null;
  inconsistencias: Array<{ campo: string; severidade: string; mensagem: string }> | null;
  status: FichaStatus;
  parecer: FichaParecer | null;
  versao: number;
  motivo_reprovacao: string | null;
  coletado_por: string | null;
  ensaiado_por: string | null;
  validado_por: string | null;
  validado_em: string | null;
  ensaio_id: string | null;
  projeto_dosagem_id: string | null;
  lote_usinagem_id: string | null;
  etapa_obra_id?: string | null;
  /** NF-e de origem (funil control-usina, unificação 2026-08-27) — null pra fichas fora desse funil. */
  nfe_id: string | null;
  nfe_numero: string | null;
  criado_por: string | null;
  criado_em: string;
  atualizado_em: string;
  badge_status: StatusBadgeStatus;
}

/**
 * Versão histórica (timeline em /fichas/[id]).
 */
export interface FichaVersaoRow {
  id: string;
  versao: number;
  atributos: Record<string, unknown>;
  resultado_bruto: Record<string, unknown>;
  resultado_calc: Record<string, unknown> | null;
  alterado_por: string | null;
  /** T-248: nome do autor, resolvido pelo app_user; nulo quando não achou (a tela mostra "—", nunca o id). */
  alterado_por_nome?: string | null;
  alterado_em: string;
  motivo: string | null;
}

// ----------------------------------------------------------------------------
// Filtros T-40 (URL searchParams)
// ----------------------------------------------------------------------------

/**
 * Filtros da listagem /fichas via URL searchParams.
 *
 * Convenção: todos opcionais; null/undefined = "sem filtro".
 */
export interface FichaFilters {
  familia: FichaFamilia | null;
  status: FichaStatus | null;
  dataInicio: string | null;
  dataFim: string | null;
  feCode: string | null;
  /** T-234: rodovia da ficha (igualdade). */
  rodovia: string | null;
  /** T-234: conformidade calculada do resultado salvo. */
  conformidade: ConformidadeFicha | null;
}

export const FICHA_FILTERS_DEFAULT: FichaFilters = {
  familia: null,
  status: null,
  dataInicio: null,
  dataFim: null,
  feCode: null,
  rodovia: null,
  conformidade: null,
};

/**
 * Parseia searchParams (Record<string, string | string[] | undefined>) para
 * `FichaFilters`. Rejeita silenciosamente valores inválidos (familia fora
 * do enum, status inválido, data mal formatada, feCode fora do padrão).
 */
export function parseFichaFilters(
  searchParams: Record<string, string | string[] | undefined>
): FichaFilters {
  const get = (key: string): string | null => {
    const v = searchParams[key];
    if (Array.isArray(v)) return v[0] ?? null;
    return v ?? null;
  };

  const familiaRaw = get("familia");
  const statusRaw = get("status");
  const dataInicioRaw = get("dataInicio");
  const dataFimRaw = get("dataFim");
  const feCodeRaw = get("feCode");
  const rodoviaRaw = get("rodovia")?.trim() ?? "";
  const conformidadeRaw = get("conformidade");

  return {
    familia: familiaRaw && isFichaFamilia(familiaRaw) ? familiaRaw : null,
    status: statusRaw && isFichaStatus(statusRaw) ? statusRaw : null,
    dataInicio:
      dataInicioRaw && isIsoDate(dataInicioRaw) ? dataInicioRaw : null,
    dataFim: dataFimRaw && isIsoDate(dataFimRaw) ? dataFimRaw : null,
    feCode:
      feCodeRaw && FE_CODE_REGEX.test(feCodeRaw.toUpperCase())
        ? feCodeRaw.toUpperCase()
        : null,
    rodovia: rodoviaRaw !== "" && rodoviaRaw.length <= 40 ? rodoviaRaw : null,
    conformidade: conformidadeRaw && isConformidade(conformidadeRaw) ? conformidadeRaw : null,
  };
}

// ----------------------------------------------------------------------------
// Filtros SegmentedControl (status)
// ----------------------------------------------------------------------------

export const FICHA_STATUS_FILTER_VALUES = [
  "todos",
  ...FICHA_STATUSES,
] as const;
export type FichaStatusFilterValue =
  (typeof FICHA_STATUS_FILTER_VALUES)[number];

export function isFichaStatusFilterValue(
  v: string
): v is FichaStatusFilterValue {
  return v === "todos" || isFichaStatus(v);
}

// ----------------------------------------------------------------------------
// Reexports para conveniência de imports únicos em componentes
// ----------------------------------------------------------------------------

export {
  FICHA_STATUSES,
  FICHA_PARECERES,
  FICHA_STATUS_LABEL,
  FICHA_ACAO_LABEL,
  isFichaStatus,
  isFichaParecer,
  podeTransitarFicha,
  podeTransitarFichaComRole,
  exigeJustificativaFicha,
  exigeValidador,
  fichaToBadgeStatus,
} from "./status";

export type {
  FichaStatus,
  FichaParecer,
  UserContext,
} from "./status";
