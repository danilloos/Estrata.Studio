import { z, msgTipo } from "@/lib/zod";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import {
  ENSAIO_ETAPAS,
  isEnsaioEtapa,
  isEnsaioFamilia,
  isEnsaioParecer,
  isEnsaioRefTipo,
  type EnsaioEtapa,
  type EnsaioFamilia,
  type EnsaioParecer,
  type EnsaioRefTipo,
} from "./status";

/**
 * Schema Zod do Ensaio (T-22 foundation).
 *
 * Autoridade: schema SQL em
 *   supabase/migrations/0006_fase_i_lab.sql (tabela `ensaio`)
 *   supabase/migrations/0011_introduce_obra.sql (retrofit obra_id)
 *
 * Campos NOT NULL no DB obrigatórios aqui; nullable opcionais.
 *
 *   familia      text NOT NULL, check in 5 valores
 *   etapa        text NOT NULL, check in 3 valores (usinagem|aplicacao|laboratorio)
 *   ref_tipo     text NOT NULL, check in 4 valores (lote|rodovia_km|projeto_dosagem|ficha)
 *   ref_id       uuid — opcional (rodovia_km não tem id; demais têm)
 *   ref_label    text — opcional, mas recomendado (display humano da referência)
 *   tipo         text NOT NULL — ex.: "teor_de_ligante", "marshall_estabilidade"
 *   norma        text — opcional, ex.: "DNIT 041-ME", "NBR 15750"
 *   resultado    jsonb NOT NULL {valor, unidade, metadata?} — paramétrico
 *   parecer      text — opcional, check in 4 valores (default null no DB)
 *   responsavel  text — opcional (nome do responsável; criado_por é auth.users)
 *   laboratorio  text — opcional
 *   data         timestamptz NOT NULL default now() — auto no insert
 *
 * `tenant_id` e `obra_id` NÃO vem do form — injetados pela server action a
 * partir do JWT (tenant) e do cookie `pavicycle_obra_id` (obra). RLS valida
 * ambos via `ensaio_write` (migration 0006 + 0011).
 *
 * `criado_por` é injetado pela action (`auth.uid()` via requireUser) — nunca
 * confiar em campo do form.
 *
 * Limites:
 *   - tipo/norma: text livres (catálogo TS T-30 vai restringir por familia,
 *     mas o DB aceita qualquer string para flexibilidade normativa).
 *   - resultado.valor: number | string (alguns ensaios são categóricos:
 *     "pass/fail", "conforme/nao_conforme").
 */

// ----------------------------------------------------------------------------
// resultado jsonb — motor paramétrico (spec Módulo 5 §2.1)
// ----------------------------------------------------------------------------

/**
 * Schema do campo `resultado jsonb`. `valor` aceita número (maioria dos
 * ensaios: teor, densidade, estabilidade) ou string (ensaios categóricos:
 * "pass"/"fail", "conforme"/"nao_conforme"). `unidade` e `metadata` são
 * opcionais — o catálogo TS (T-30) vai refinar por tipo.
 *
 * T-23 (UI) usa esse schema para gerar o form dinâmico do resultado.
 */
export const ENSAIO_RESULTADO_SCHEMA = z.object({
  valor: z.union([z.number(), z.string().trim().min(1)]),
  unidade: z.string().trim().max(20).optional(),
  metadata: z
    .record(z.string(), z.unknown())
    .optional(),
});

export type EnsaioResultado = z.infer<typeof ENSAIO_RESULTADO_SCHEMA>;

// ----------------------------------------------------------------------------
// Form schema (T-22 antecipa T-23)
// ----------------------------------------------------------------------------

/**
 * Nota sobre opcionais vazios: campos de texto opcionais usam
 * `.transform((v) => (v === "" ? undefined : v)).optional()` em vez de
 * `.optional().or(z.literal("").transform(() => undefined))`.
 *
 * Motivo: com `.or()`, a primeira branch `.string().optional()` aceita ""
 * e o Zod para no primeiro sucesso — a transform da segunda branch nunca
 * roda, e "" chega intacto no output, quebrando `?? null` em
 * buildInsertPayload. A exceção é `ref_id`, que tem `.guid()` antes do
 * `.or()` (UUID rejeita "", então a segunda branch de fato roda lá).
 */
export const ENSAIO_FORM_SCHEMA = z.object({
  familia: z
    .string()
    .trim()
    .min(1, "Família é obrigatória")
    .refine(isEnsaioFamilia, "Família inválida"),
  etapa: z
    .string()
    .trim()
    .min(1, "Etapa é obrigatória")
    .refine(isEnsaioEtapa, "Etapa inválida"),
  ref_tipo: z
    .string()
    .trim()
    .min(1, "Tipo de referência é obrigatório")
    .refine(isEnsaioRefTipo, "Tipo de referência inválido"),
  ref_id: z
    .string()
    .trim()
    .guid("Referência inválida")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  ref_label: z
    .string()
    .trim()
    .max(200, "Máximo 200 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  tipo: z
    .string()
    .trim()
    .min(1, "Tipo de ensaio é obrigatório")
    .max(100, "Máximo 100 caracteres"),
  norma: z
    .string()
    .trim()
    .max(100, "Máximo 100 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  resultado_valor: z
    .union([
      z.number({ error: msgTipo("Valor do resultado inválido") }),
      z.string().trim().min(1, "Valor do resultado é obrigatório"),
    ]),
  resultado_unidade: z
    .string()
    .trim()
    .max(20, "Máximo 20 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  parecer: z
    .string()
    .trim()
    .refine((v) => v === "" || isEnsaioParecer(v), "Parecer inválido")
    // transform converte "" → undefined no output, garantindo que o tipo
    // inferido seja `EnsaioParecer | undefined` (sem o "" que `.or()`
    // deixaria na união, quebrando a atribuição em EnsaioParecer | null).
    .transform((v): EnsaioParecer | undefined =>
      v === "" || !isEnsaioParecer(v) ? undefined : v
    )
    .optional(),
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
  data: z
    .string()
    .trim()
    .min(1, "Data do ensaio é obrigatória")
    .refine(isIsoDateTime, "Use o formato AAAA-MM-DDTHH:MM"),
});

export type EnsaioFormValues = z.infer<typeof ENSAIO_FORM_SCHEMA>;

/**
 * Output do insert: mescla form + obra_id (cookie) + resultado montado.
 * `tenant_id` e `criado_por` são injetados pelo caller (queries.createEnsaio)
 * a partir do JWT/app_user. `data` é ISO timestamp (form) ou default now().
 */
export interface EnsaioInsertPayload {
  familia: EnsaioFamilia;
  etapa: EnsaioEtapa;
  ref_tipo: EnsaioRefTipo;
  ref_id: string | null;
  ref_label: string | null;
  tipo: string;
  norma: string | null;
  resultado: EnsaioResultado;
  parecer: EnsaioParecer | null;
  responsavel: string | null;
  laboratorio: string | null;
  data: string;
  obra_id: string;
}

/**
 * Constrói o payload de insert a partir dos valores validados do form +
 * obra_id (cookie). Monta o jsonb `resultado` a partir dos campos planos
 * `resultado_valor` + `resultado_unidade` do form.
 *
 * `tenant_id` e `criado_por` são injetados pelo caller (queries.createEnsaio).
 */
export function buildInsertPayload(
  values: EnsaioFormValues,
  obraId: string
): EnsaioInsertPayload {
  const resultado: EnsaioResultado = {
    valor: values.resultado_valor,
  };
  if (values.resultado_unidade) {
    resultado.unidade = values.resultado_unidade;
  }

  // ref_id é obrigatório para tipos que apontam para entidade; opcional
  // apenas para rodovia_km (ref_label carrega a localização).
  const refId =
    values.ref_tipo === "rodovia_km" ? null : values.ref_id ?? null;

  return {
    familia: values.familia,
    etapa: values.etapa,
    ref_tipo: values.ref_tipo,
    ref_id: refId,
    ref_label: values.ref_label ?? null,
    tipo: values.tipo,
    norma: values.norma ?? null,
    resultado,
    parecer: values.parecer ?? null,
    responsavel: values.responsavel ?? null,
    laboratorio: values.laboratorio ?? null,
    data: values.data,
    obra_id: obraId,
  };
}

// ----------------------------------------------------------------------------
// Tipos de leitura (queries → UI)
// ----------------------------------------------------------------------------

/**
 * Registro de ensaio retornado pela listagem.
 *
 * `resultado_valor`/`resultado_unidade` são extraídos do jsonb para exibição
 * direta na DataTable (T-23). O jsonb cru fica acessível via
 * `resultado_metadata` quando necessário (T-29+).
 *
 * Colunas sugeridas para a DataTable (T-23 spec):
 *   Data | Tipo | Referência (ref_label) | Etapa | Resultado | Parecer
 */
export interface EnsaioListRow {
  id: string;
  data: string;
  familia: EnsaioFamilia;
  etapa: EnsaioEtapa;
  ref_tipo: EnsaioRefTipo;
  ref_id: string | null;
  ref_label: string | null;
  tipo: string;
  norma: string | null;
  resultado_valor: number | string | null;
  resultado_unidade: string | null;
  parecer: EnsaioParecer | null;
  responsavel: string | null;
  laboratorio: string | null;
  criado_em: string;
}

/**
 * Registro completo de ensaio para a tela de Detalhe (T-23+).
 *
 * Estende `EnsaioListRow` com:
 *   - `resultado_metadata` (jsonb cru preservado)
 *   - `criado_por` (uuid auth.users — nome resolvido pela query se possível)
 *   - `atualizado_em` (auditoria via trigger)
 */
export interface EnsaioDetalhe extends EnsaioListRow {
  resultado_metadata: Record<string, unknown> | null;
  criado_por: string | null;
  criado_por_nome: string | null;
  atualizado_em: string | null;
}

/**
 * Opção para `<select>` de lotes no form de ensaio (etapa=usinagem).
 * Mesmo padrão de lib/lote/queries.ts (SelectOption).
 */
export interface EnsaioSelectOption {
  id: string;
  nome: string;
  codigo?: string | null;
}

// ----------------------------------------------------------------------------
// Helpers de exibição
// ----------------------------------------------------------------------------

/**
 * Mapa EnsaioParecer → StatusBadgeStatus.
 *
 *   aprovado  → aprovado  (success)
 *   reprovado → reprovado (danger)
 *   em_curso  → em-execucao (attention — StatusBadge usa kebab-case)
 *   repetir   → rascunho (neutral — StatusBadge não tem "repetir"; "rascunho"
 *               compartilha o tom neutral. T-23 pode adicionar "repetir" ao
 *               StatusBadge se quiser distinção visual.)
 *
 * `null` (sem parecer) → rascunho (neutral — exibe "Sem parecer").
 */
export function toBadgeStatus(parecer: EnsaioParecer | null): StatusBadgeStatus {
  switch (parecer) {
    case "aprovado":
      return "aprovado";
    case "reprovado":
      return "reprovado";
    case "em_curso":
      return "em-execucao";
    case "repetir":
      return "rascunho";
    default:
      return "rascunho";
  }
}

/**
 * Formata valor + unidade do jsonb resultado.
 * - Number: pt-BR com até 3 casas; suffixa unidade quando presente.
 * - String: devolve como está (categóricos "conforme", "Faixa IV — conforme").
 * - Null: "—".
 */
export function formatResultado(
  valor: number | string | null,
  unidade: string | null
): string {
  if (valor === null || valor === undefined) return "—";
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) return "—";
    const formatted = valor.toLocaleString("pt-BR", {
      maximumFractionDigits: 3,
    });
    return unidade ? `${formatted} ${unidade}` : formatted;
  }
  return unidade ? `${valor} ${unidade}` : valor;
}

// ----------------------------------------------------------------------------
// Helpers internos
// ----------------------------------------------------------------------------

function isIsoDateTime(value: string): boolean {
  // Aceita AAAA-MM-DD (date-only) ou AAAA-MM-DDTHH:MM[:SS] (datetime-local).
  // O DB column é timestamptz; server action normaliza para ISO completo.
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) ||
    (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && !Number.isNaN(Date.parse(value)))
  );
}

/**
 * Lista imutável das 5 familias — reexportada para conveniência de imports.
 * O catálogo canônico de tipos por familia vive em lib/domain/ensaio_catalogo
 * (T-30 — fora do escopo T-22 foundation).
 */
export const ETAPAS = ENSAIO_ETAPAS;
