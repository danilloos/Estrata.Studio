import { z, msgTipo } from "@/lib/zod";
import { isIsoDate } from "@/lib/domain/format";
import {
  ETAPA_SERVICO_LABEL,
  ETAPAS_SERVICO,
  MOTIVO_APLICACAO_LABEL,
  MOTIVOS_APLICACAO,
  PRODUCAO_UNIDADE_LABEL,
  PRODUCAO_UNIDADES,
  TRECHO_FAIXA_LABEL,
  TRECHO_FAIXAS,
  TRECHO_PISTA_LABEL,
  TRECHO_PISTAS,
  TRECHO_SENTIDO_LABEL,
  TRECHO_SENTIDOS,
  TRECHO_TIPO_LABEL,
  TRECHO_TIPOS,
  isTrechoFaixa,
  isTrechoPista,
  isTrechoSentido,
  type TrechoFaixa,
  type TrechoPista,
  type TrechoSentido,
  type TrechoTipo,
} from "./status";
import { faixaNormalizada } from "./faixa_schema";

/**
 * Schema Zod do Trecho — **base compartilhada** + cadastro de trecho.
 *
 * Fica na raiz do módulo depois da fatia 4 do T-53. O que era específico de
 * um sub-domínio saiu para a vertical slice dele, ao lado da `queries.ts` que
 * a fatia 1 já tinha criado:
 *
 *   `aplicacao/schema.ts` · `periodo/schema.ts` · `producao/schema.ts`
 *
 * O que sobra aqui é o que os três realmente compartilham — `TRECHO_BASE_FIELDS`,
 * `buildTrechoInsert` ("reutilizado por T-28 e T-29", diz o próprio comentário
 * original), `buildPointGeom`, `trechoKmRefine` — mais o cadastro
 * de trecho (consumido por `lib/admin/obra/actions.ts`) e o **barril de
 * re-export do `./status`**, que 31 arquivos consomem e por isso não foi mexido.
 *
 * Autoridade: schema SQL em
 *   supabase/migrations/0016_trecho_aplicacao_producao.sql
 *     - tabela `trecho` (rodovia, km_inicial, km_final, sentido, pista, faixa, geom)
 *     - tabela `aplicacao_cbuq` (trecho_id, lote_id?, usina_id?, data_aplicacao,
 *        motivo_aplicacao, espessura_mm, area_m2, quantidade_t, temperatura_c?)
 *     - tabela `producao_etapa` (trecho_id, periodo_medicao_id, empreiteira_id,
 *        etapa_servico, etapa_outro_descricao?, quantidade, unidade, valor_unitario?)
 */

// ----------------------------------------------------------------------------
// Geometria helper
// ----------------------------------------------------------------------------

/**
 * Constrói o objeto GeoJSON Point aceito pelo Supabase para colunas geometry.
 *
 * PostgREST espera `{ type: "Point", coordinates: [longitude, latitude] }`
 * para column type `geometry(Point, 4326)`. Note a ordem: **lng antes de lat**
 * (convenção GeoJSON — oposta da convenção lat/lng).
 */
export function buildPointGeom(
  latitude: number,
  longitude: number,
): { type: "Point"; coordinates: [number, number] } {
  return { type: "Point", coordinates: [longitude, latitude] };
}

// ----------------------------------------------------------------------------
// Base compartilhada — TRECHO_BASE_FIELDS
// ----------------------------------------------------------------------------

/**
 * Campos compartilhados entre T-28 (aplicação) e T-29 (produção).
 *
 * Estes campos são extraídos do form e usados para criar a row em `trecho`
 * antes da row filha (`aplicacao_cbuq` ou `producao_etapa`).
 *
 * `latitude`/`longitude` substituem `geom` no form (números são mais fáceis
 * de validar e renderizar inputs que texto WKT). O builder converte para
 * `{ type: "Point", coordinates: [lng, lat] }` ao montar o insert payload.
 *
 * IMPORTANTE: o check `km_final >= km_inicial` NÃO está neste objeto — é
 * aplicado em cada schema final via `.refine(trechoKmRefine, ...)`. Razão:
 * `z.object().refine()` retorna `ZodEffects` que não suporta `.extend()`.
 */
export const TRECHO_BASE_FIELDS = z.object({
  rodovia: z
    .string()
    .trim()
    .min(1, "Rodovia é obrigatória")
    .max(20, "Máximo 20 caracteres"),
  km_inicial: z
    .number({ error: msgTipo("KM inicial deve ser numérico") })
    .min(0, "KM inicial deve ser ≥ 0"),
  km_final: z
    .number({ error: msgTipo("KM final deve ser numérico") })
    .min(0, "KM final deve ser ≥ 0"),
  sentido: z
    .string()
    .trim()
    .min(1, "Sentido é obrigatório")
    .refine(isTrechoSentido, "Sentido inválido"),
  pista: z
    .string()
    .trim()
    .min(1, "Pista é obrigatória")
    .refine(isTrechoPista, "Pista inválida"),
  faixa: z
    .string()
    .trim()
    .min(1, "Faixa é obrigatória")
    .transform(faixaNormalizada)
    .refine(isTrechoFaixa, "Faixa inválida"),
  latitude: z
    .number({ error: msgTipo("Latitude deve ser numérica") })
    .min(-90, "Latitude mínima: -90")
    .max(90, "Latitude máxima: 90"),
  longitude: z
    .number({ error: msgTipo("Longitude deve ser numérica") })
    .min(-180, "Longitude mínima: -180")
    .max(180, "Longitude máxima: 180"),
});

export type TrechoBaseValues = z.infer<typeof TRECHO_BASE_FIELDS>;

/**
 * Refine compartilhado: valida que km_final >= km_inicial.
 * Espelha o CHECK constraint `trecho_km_consistent` no DB. Exportado — 3º
 * consumidor (Fase 2 fresagem) além de T-28/T-29 internos justifica reuso
 * em vez de reimplementar o mesmo refine pela 3ª vez.
 */
export function trechoKmRefine(d: {
  km_inicial: number;
  km_final: number;
}): boolean {
  return d.km_final >= d.km_inicial;
}

/**
 * Payload de insert para `trecho` (criado antes da row filha aplicacao_cbuq).
 *
 * Não inclui `tenant_id`/`obra_id`/`criado_por` — injetados pelo caller
 * (`createAplicacao` em queries.ts) via JWT/cookie/auth.uid().
 *
 * `latitude`/`longitude` são gravados como colunas numéricas (denormalizadas
 * de `geom`) para SELECT simples sem ST_X/ST_Y (padrão `estoque_pilha`).
 */
export interface TrechoInsertPayload {
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: TrechoSentido;
  pista: TrechoPista;
  faixa: TrechoFaixa;
  latitude: number;
  longitude: number;
  geom: { type: "Point"; coordinates: [number, number] };
  obra_id: string;
}

/**
 * Constrói payload para insert em `trecho` a partir de valores base.
 *
 * Reutilizado por T-28 (createAplicacao) e T-29 (createProducaoEtapa).
 * Não inclui `tenant_id`/`criado_por` — injetados pelo caller.
 */
export function buildTrechoInsert(
  base: TrechoBaseValues,
  obraId: string,
): TrechoInsertPayload {
  return {
    rodovia: base.rodovia,
    km_inicial: base.km_inicial,
    km_final: base.km_final,
    sentido: base.sentido,
    pista: base.pista,
    faixa: base.faixa,
    latitude: base.latitude,
    longitude: base.longitude,
    geom: buildPointGeom(base.latitude, base.longitude),
    obra_id: obraId,
  };
}

// ----------------------------------------------------------------------------
// Cadastro de trecho (funil Control, 2026-08-24) — TRECHO_CADASTRO_SCHEMA
// ----------------------------------------------------------------------------

/** Teto do km no cadastro (mesmo do wizard de segmento); a coluna é numeric(10,3). */
const KM_CADASTRO_MAX = 99_999.999;
const MSG_KM_MAX = (rotulo: string) => `${rotulo} deve ser no máximo 99.999,999`;

/**
 * Schema do cadastro standalone de trecho em `/admin/obras/[id]` (Admin
 * Cliente/Master). Separado de `TRECHO_BASE_FIELDS` de propósito: os 3
 * consumidores existentes (T-28/T-29/fresagem) sempre criam trecho `linear`
 * completo junto de uma row filha — não precisam de `tipo` nem de campos
 * opcionais. Este schema é o único que lida com `pontual` (bueiro, ponte):
 * quando `tipo='pontual'`, sentido/pista/faixa/km_final ficam de fora do
 * form e saem `null` no insert (espelha o CHECK `trecho_linear_completo`
 * da migration 0046).
 */
export const TRECHO_CADASTRO_SCHEMA = z
  .object({
    tipo: z.enum(TRECHO_TIPOS as [TrechoTipo, ...TrechoTipo[]]),
    rodovia: z
      .string()
      .trim()
      .min(1, "Rodovia é obrigatória")
      .max(20, "Máximo 20 caracteres"),
    km_inicial: z
      .number({ error: msgTipo("KM inicial deve ser numérico") })
      .min(0, "KM inicial deve ser ≥ 0")
      .max(KM_CADASTRO_MAX, MSG_KM_MAX("KM inicial")),
    km_final: z
      .number({ error: msgTipo("KM final deve ser numérico") })
      .min(0, "KM final deve ser ≥ 0")
      .max(KM_CADASTRO_MAX, MSG_KM_MAX("KM final"))
      .optional(),
    sentido: z.string().trim().optional(),
    pista: z.string().trim().optional(),
    faixa: z.string().trim().transform(faixaNormalizada).optional(),
    latitude: z
      .number({ error: msgTipo("Latitude deve ser numérica") })
      .min(-90, "Latitude mínima: -90")
      .max(90, "Latitude máxima: 90"),
    longitude: z
      .number({ error: msgTipo("Longitude deve ser numérica") })
      .min(-180, "Longitude mínima: -180")
      .max(180, "Longitude máxima: 180"),
  })
  .superRefine((d, ctx) => {
    if (d.tipo !== "linear") return;
    if (d.km_final === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["km_final"],
        message: "KM final é obrigatório para trecho linear",
      });
    } else if (d.km_final < d.km_inicial) {
      ctx.addIssue({
        code: "custom",
        path: ["km_final"],
        message: "KM final deve ser maior ou igual ao inicial",
      });
    }
    if (!d.sentido || !isTrechoSentido(d.sentido)) {
      ctx.addIssue({
        code: "custom",
        path: ["sentido"],
        message: "Sentido é obrigatório para trecho linear",
      });
    }
    if (!d.pista || !isTrechoPista(d.pista)) {
      ctx.addIssue({
        code: "custom",
        path: ["pista"],
        message: "Pista é obrigatória para trecho linear",
      });
    }
    if (!d.faixa || !isTrechoFaixa(d.faixa)) {
      ctx.addIssue({
        code: "custom",
        path: ["faixa"],
        message: "Faixa é obrigatória para trecho linear",
      });
    }
  });

export type TrechoCadastroValues = z.infer<typeof TRECHO_CADASTRO_SCHEMA>;

export interface TrechoCadastroInsertPayload {
  tipo: TrechoTipo;
  rodovia: string;
  km_inicial: number;
  km_final: number | null;
  sentido: TrechoSentido | null;
  pista: TrechoPista | null;
  faixa: TrechoFaixa | null;
  latitude: number;
  longitude: number;
  geom: { type: "Point"; coordinates: [number, number] };
  obra_id: string;
}

/** Constrói o payload de insert do cadastro — nulls os campos lineares quando pontual. */
export function buildTrechoCadastroInsert(
  values: TrechoCadastroValues,
  obraId: string,
): TrechoCadastroInsertPayload {
  const linear = values.tipo === "linear";
  return {
    tipo: values.tipo,
    rodovia: values.rodovia,
    km_inicial: values.km_inicial,
    km_final: linear ? (values.km_final ?? null) : null,
    sentido:
      linear && values.sentido && isTrechoSentido(values.sentido)
        ? values.sentido
        : null,
    pista:
      linear && values.pista && isTrechoPista(values.pista)
        ? values.pista
        : null,
    faixa:
      linear && values.faixa && isTrechoFaixa(values.faixa)
        ? values.faixa
        : null,
    latitude: values.latitude,
    longitude: values.longitude,
    geom: buildPointGeom(values.latitude, values.longitude),
    obra_id: obraId,
  };
}

export interface TrechoCadastroRow {
  id: string;
  tipo: TrechoTipo;
  rodovia: string;
  km_inicial: number;
  km_final: number | null;
  sentido: TrechoSentido | null;
  pista: TrechoPista | null;
  faixa: TrechoFaixa | null;
  criado_em: string;
}

// ----------------------------------------------------------------------------
// Reexports para conveniência de imports únicos em componentes
// ----------------------------------------------------------------------------

export {
  TRECHO_SENTIDOS,
  TRECHO_PISTAS,
  TRECHO_FAIXAS,
  TRECHO_TIPOS,
  MOTIVOS_APLICACAO,
  ETAPAS_SERVICO,
  PRODUCAO_UNIDADES,
  TRECHO_SENTIDO_LABEL,
  TRECHO_PISTA_LABEL,
  TRECHO_FAIXA_LABEL,
  TRECHO_TIPO_LABEL,
  MOTIVO_APLICACAO_LABEL,
  ETAPA_SERVICO_LABEL,
  PRODUCAO_UNIDADE_LABEL,
} from "./status";
// ----------------------------------------------------------------------------
// Helpers internos
// ----------------------------------------------------------------------------

