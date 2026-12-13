import { z, msgTipo } from "@/lib/zod";
import { isIsoDate } from "@/lib/domain/format";
import {
  TRECHO_BASE_FIELDS,
  buildTrechoInsert,
  type TrechoBaseValues,
  type TrechoInsertPayload,
} from "@/lib/trecho/schema";
import { isTrechoSentido, type TrechoSentido } from "@/lib/trecho/status";
import type { TipoEnsaioCampo } from "./status";
import { isTipoEnsaioCampo } from "./status";
import { calcGcPercent, avaliarR5, META_GC_PERCENT_DEFAULT } from "./regras";

/**
 * Schema Zod do ensaio de campo (T-30).
 *
 * Autoridade: schema SQL em
 *   supabase/migrations/0021_t30_ensaio_campo_corpo_prova.sql
 *     - tabela `ensaio_campo` (trecho-bound, filha de trecho)
 *     - tabela `corpo_prova` (filha 1:N, medição por CP)
 *
 * Estrutura master-detail: o form tem um cabeçalho (atributos do trecho +
 * tipo_ensaio + data) e um array de corpos de prova (grid editável). Espelha
 * o padrão do `trecho` (TRECHO_BASE_FIELDS + buildTrechoInsert reusado) +
 * `ensaio` (optional text fields via `.transform((v) => v === "" ? undefined))`).
 *
 * Campos de rastreabilidade individual do corpo de prova:
 *   - cp_numero, data_extracao, densidades → medição por CP extraído
 *   - gc_percent → calculado em TS (calcGcPercent), persistido denormalizado
 *   - conforme → avaliação R5 (gc_percent ≥ meta)
 */

// ----------------------------------------------------------------------------
// Sub-schema: corpo de prova (CP)
// ----------------------------------------------------------------------------

/**
 * Schema de um corpo de prova individual no grid editável.
 *
 * `densidade_*` e `teor_aferido` são opcionais no form (nem todo tipo_ensaio
 * mede densidades — deflexão/granulometria podem não ter). gc_percent e
 * conforme são COMPUTADOS no build (não vêm do form).
 */
export const CORPO_PROVA_SCHEMA = z.object({
  cp_numero: z
    .string()
    .trim()
    .min(1, "Nº do CP é obrigatório")
    .max(50, "Máximo 50 caracteres"),
  data_extracao: z
    .string()
    .trim()
    .min(1, "Data de extração é obrigatória")
    .refine(isIsoDate, "Use o formato AAAA-MM-DD"),
  densidade_cp_extraido: z
    .number({ error: msgTipo("Densidade do CP deve ser numérica") })
    .positive("Densidade do CP deve ser > 0")
    .max(10, "Densidade máxima: 10 g/cm³")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  densidade_dosagem_laboratorio: z
    .number({ error: msgTipo("Densidade de dosagem deve ser numérica") })
    .positive("Densidade de dosagem deve ser > 0")
    .max(10, "Densidade máxima: 10 g/cm³")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  teor_aferido: z
    .number({ error: msgTipo("Teor aferido deve ser numérico") })
    .min(0, "Teor aferido deve ser ≥ 0")
    .max(20, "Teor aferido máximo: 20%")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  observacao: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
});

export type CorpoProvaFormValues = z.infer<typeof CORPO_PROVA_SCHEMA>;

// ----------------------------------------------------------------------------
// Form schema — ENSAIO_CAMPO_FORM_SCHEMA (master + detail)
// ----------------------------------------------------------------------------

/**
 * Schema do form de ensaio de campo (T-30).
 *
 * Herda TRECHO_BASE_FIELDS (rodovia, km, sentido, pista, faixa, lat, lng) +
 * adiciona campos do cabeçalho + array de corpos de prova (≥1 obrigatório).
 *
 * `.refine(trechoKmRefine)` valida km_final ≥ km_inicial (espelha APLICACAO_FORM_SCHEMA).
 */
export const ENSAIO_CAMPO_FORM_SCHEMA = TRECHO_BASE_FIELDS.extend({
  tipo_ensaio: z
    .string()
    .trim()
    .min(1, "Tipo de ensaio é obrigatório")
    .refine(isTipoEnsaioCampo, "Tipo de ensaio inválido"),
  data_ensaio: z
    .string()
    .trim()
    .min(1, "Data do ensaio é obrigatória")
    .refine(isIsoDate, "Use o formato AAAA-MM-DD"),
  aplicacao_id: z
    .string()
    .trim()
    .guid("Aplicação inválida")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  responsavel: z
    .string()
    .trim()
    .max(200, "Máximo 200 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  laboratorio: z
    .string()
    .trim()
    .max(200, "Máximo 200 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  observacao: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  corpos_prova: z
    .array(CORPO_PROVA_SCHEMA)
    .min(1, "Adicione pelo menos 1 corpo de prova"),
}).refine(
  (d) => d.km_final >= d.km_inicial,
  { message: "KM final deve ser maior ou igual ao inicial", path: ["km_final"] }
);

export type EnsaioCampoFormValues = z.infer<typeof ENSAIO_CAMPO_FORM_SCHEMA>;

// ----------------------------------------------------------------------------
// Payloads de insert
// ----------------------------------------------------------------------------

/**
 * Payload de insert para `ensaio_campo`.
 *
 * `trecho_id` vem do insert anterior (queries.createEnsaioCampo).
 * `tenant_id`/`obra_id`/`criado_por` injetados pelo caller.
 */
export interface EnsaioCampoInsertPayload {
  trecho_id: string;
  aplicacao_id: string | null;
  tipo_ensaio: TipoEnsaioCampo;
  data_ensaio: string;
  responsavel: string | null;
  laboratorio: string | null;
  observacao: string | null;
  obra_id: string;
}

/**
 * Payload de insert para `corpo_prova`.
 *
 * `ensaio_campo_id` vem do insert anterior. gc_percent e conforme são
 * computados aqui (não no form) — persistidos denormalizados para queries
 * de listagem/heatmap sem recompute.
 */
export interface CorpoProvaInsertPayload {
  ensaio_campo_id: string;
  cp_numero: string;
  data_extracao: string;
  densidade_cp_extraido: number | null;
  densidade_dosagem_laboratorio: number | null;
  gc_percent: number | null;
  teor_aferido: number | null;
  conforme: boolean | null;
  observacao: string | null;
}

/**
 * Constrói o payload de trecho (reuso de lib/trecho/schema).
 *
 * Retorna o TrechoInsertPayload para o primeiro insert do fluxo 3-pass.
 * `tenant_id`/`criado_por` são injetados pelo caller.
 */
export function buildTrechoPayload(
  values: TrechoBaseValues,
  obraId: string
): TrechoInsertPayload {
  return buildTrechoInsert(values, obraId);
}

/**
 * Constrói o payload de insert para `ensaio_campo`.
 */
export function buildEnsaioCampoInsert(
  values: EnsaioCampoFormValues,
  trechoId: string,
  obraId: string
): EnsaioCampoInsertPayload {
  return {
    trecho_id: trechoId,
    aplicacao_id: values.aplicacao_id ?? null,
    tipo_ensaio: values.tipo_ensaio as TipoEnsaioCampo,
    data_ensaio: values.data_ensaio,
    responsavel: values.responsavel ?? null,
    laboratorio: values.laboratorio ?? null,
    observacao: values.observacao ?? null,
    obra_id: obraId,
  };
}

/**
 * Constrói os payloads de insert para os corpos de prova.
 *
 * Computa gc_percent (calcGcPercent) e conforme (avaliarR5) para cada CP,
 * persistindo denormalizado. Retorna array pronto para insert batch.
 */
export function buildCorposProvaInsert(
  values: EnsaioCampoFormValues,
  ensaioCampoId: string,
  metaGc: number = META_GC_PERCENT_DEFAULT
): CorpoProvaInsertPayload[] {
  return values.corpos_prova.map((cp) => {
    const gcPercent = calcGcPercent(
      cp.densidade_cp_extraido ?? null,
      cp.densidade_dosagem_laboratorio ?? null
    );
    const avaliacao = avaliarR5(gcPercent, metaGc);
    // conforme = null quando não há GC (densidades ausentes); false quando
    // reprovado; true quando conforme. Permite diferenciar na UI.
    const conforme = gcPercent == null ? null : avaliacao.conforme;
    return {
      ensaio_campo_id: ensaioCampoId,
      cp_numero: cp.cp_numero,
      data_extracao: cp.data_extracao,
      densidade_cp_extraido: cp.densidade_cp_extraido ?? null,
      densidade_dosagem_laboratorio: cp.densidade_dosagem_laboratorio ?? null,
      gc_percent: gcPercent,
      teor_aferido: cp.teor_aferido ?? null,
      conforme,
      observacao: cp.observacao ?? null,
    };
  });
}

// ----------------------------------------------------------------------------
// Tipos de leitura (queries → UI)
// ----------------------------------------------------------------------------

/** Trecho JOIN fields (espelha lib/trecho/_shared TrechoJoinRow). */
export interface TrechoJoinRow {
  id: string;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: string;
  pista: string;
  faixa: string;
  latitude: number | null;
  longitude: number | null;
}

/**
 * Registro de ensaio_campo retornado pela listagem.
 *
 * `trecho_*` vêm do join client-side (fetchTrechoMap pattern). `cp_count` e
 * `conformidade` são agregados para exibição na DataTable.
 */
export interface EnsaioCampoListRow {
  id: string;
  data_ensaio: string;
  tipo_ensaio: TipoEnsaioCampo;
  trecho_rodovia: string;
  trecho_km_inicial: number;
  trecho_km_final: number;
  aplicacao_id: string | null;
  responsavel: string | null;
  laboratorio: string | null;
  observacao: string | null;
  cp_count: number;
  /** "conforme" (todos CPs ok) | "reprovado" (algum CP abaixo da meta) | "sem_dado" (CPs sem GC) */
  conformidade: "conforme" | "reprovado" | "sem_dado";
}

/** Corpo de prova no detalhe do ensaio. */
export interface CorpoProvaRow {
  id: string;
  cp_numero: string;
  data_extracao: string;
  densidade_cp_extraido: number | null;
  densidade_dosagem_laboratorio: number | null;
  gc_percent: number | null;
  teor_aferido: number | null;
  conforme: boolean | null;
  observacao: string | null;
}

/** Detalhe completo do ensaio_campo (cabeçalho + trecho + CPs). */
export interface EnsaioCampoDetalhe {
  id: string;
  data_ensaio: string;
  tipo_ensaio: TipoEnsaioCampo;
  aplicacao_id: string | null;
  responsavel: string | null;
  laboratorio: string | null;
  observacao: string | null;
  criado_por_nome: string | null;
  criado_em: string;
  atualizado_em: string;
  trecho: TrechoJoinRow | null;
  corpos_prova: CorpoProvaRow[];
}

/** Option para `<select>` de aplicação (dropdown opcional no form). */
export interface AplicacaoSelectOption {
  id: string;
  nome: string;
}

/** Reexporta TrechoSentido para conveniência da UI. */
export type { TrechoSentido };
