import { z, msgTipo } from "@/lib/zod";
import { isIsoDate } from "@/lib/domain/format";
import { LOTE_STATUSES, isLoteStatus, type LoteCiclo, type LoteStatus } from "./status";
import type { StatusBadgeStatus } from "@/lib/domain/types";

/**
 * Schema Zod do Lote de Usinagem (T-15 / T-O0).
 *
 * Autoridade: schema SQL em
 * supabase/migrations/0003_fase2_usinagem.sql (tabelas `lote_usinagem` +
 * `projeto_dosagem`) + 0010_lote_usinagem_nfe_id.sql (coluna `nfe_id` FK)
 * + 0011_introduce_obra.sql (coluna `obra_id` substitui `project_id` em
 * `lote_usinagem`; `projeto_dosagem` PERMANECE com `project_id`).
 *
 * Campos NOT NULL no DB obrigatórios aqui; nullable opcionais.
 *
 *   ticket              text NOT NULL, unique (obra_id, ticket)
 *   data_usinagem       date NOT NULL
 *   dosagem_id          uuid NOT NULL FK → projeto_dosagem(id)
 *   quantidade_usinada_t numeric(14,3) NOT NULL CHECK > 0
 *   usina               text — opcional
 *   teor_ligante_aferido numeric(6,3) — opcional, escala 0-100 (ex.: 5,2)
 *   teor_rap_aferido     numeric(6,3) — opcional, escala 0-100
 *   temperatura_mistura  numeric(6,2) — opcional, °C
 *   temperatura_ambiente numeric(6,2) — opcional, °C
 *   placa_caminhao       text — opcional
 *   rodovia              text — opcional
 *   km                   text — opcional
 *   nfe_id               uuid — opcional, FK → nota_fiscal(id) (adicionada em 0010)
 *   pilha_id             uuid — opcional, FK → estoque_pilha(id) (adicionada em 0015 — T-20)
 *   observacao           text — opcional
 *
 * `tenant_id` NÃO vem do form — injetado pela server action a partir do JWT
 * (`current_tenant_id()`), que é também o que a policy RLS valida.
 *
 * `obra_id` é hidden no form (preenchido pela action a partir do cookie
 * `pavicycle_obra_id`).
 *
 * `status` NÃO vai no form — o DB dá default 'rascunho'. Transições de status
 * (rascunho→valido→bloqueado→liberado) são fluxo separado (T-16 detalhe),
 * acionado pelo motor de regras T-14.
 *
 * `justificativa` também NÃO vai no cadastro — só é preenchida no fluxo de
 * bloqueio (T-16 detalhe), quando o motor T-14 detecta teor fora da
 * tolerância.
 *
 * Limites numéricos:
 *   - teores: 0-100 (%), aceitam 3 casas decimais (numeric(6,3))
 *   - temperaturas: -50 a 200 (°C), 2 casas (numeric(6,2))
 *   - quantidade: 0 < x ≤ 999_999_999 (cabe em numeric(14,3))
 */

const TEOR_MIN = 0;
const TEOR_MAX = 100;
const TEMP_MIN = -50;
const TEMP_MAX = 200;

export const LOTE_FORM_SCHEMA = z.object({
  ticket: z
    .string()
    .trim()
    .min(1, "Informe o ticket do lote")
    .max(50, "Máximo 50 caracteres"),
  data_usinagem: z
    .string()
    .trim()
    .min(1, "Data de usinagem é obrigatória")
    .refine(isIsoDate, "Use o formato AAAA-MM-DD"),
  dosagem_id: z
    .string()
    .trim()
    .min(1, "Selecione a dosagem")
    .guid("Dosagem inválida"),
  quantidade_usinada_t: z
    .number({ error: msgTipo("Informe um número") })
    .positive("Quantidade deve ser maior que zero")
    .max(999_999_999, "Quantidade acima do limite da coluna"),
  // `.trim().max().optional()` sozinho NÃO normaliza "" → undefined: o
  // schema-base já aceita string vazia (sem `.min(1)`), então o `.or()`
  // nunca dispara — mesma armadilha documentada em `optionalString` de
  // `lib/pilha/schema.ts`. Preprocess resolve antes do resto da cadeia rodar.
  // (T-107 spawn, fix 2026-09-22: os 4 campos de texto livre abaixo tinham o
  // `.or()` morto — string vazia ia pro banco como "" em vez de null.)
  usina: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(100, "Máximo 100 caracteres").optional()
  ),
  usina_id: z
    .string()
    .trim()
    .guid("Usina inválida")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  teor_ligante_aferido: z
    .number({ error: msgTipo("Informe um número") })
    .min(TEOR_MIN, "Teor deve ser ≥ 0")
    .max(TEOR_MAX, "Teor deve ser ≤ 100")
    .optional(),
  teor_rap_aferido: z
    .number({ error: msgTipo("Informe um número") })
    .min(TEOR_MIN, "%RAP deve ser ≥ 0")
    .max(TEOR_MAX, "%RAP deve ser ≤ 100")
    .optional(),
  temperatura_mistura: z
    .number({ error: msgTipo("Informe um número") })
    .min(TEMP_MIN, "Temperatura inválida")
    .max(TEMP_MAX, "Temperatura inválida")
    .optional(),
  temperatura_ambiente: z
    .number({ error: msgTipo("Informe um número") })
    .min(TEMP_MIN, "Temperatura inválida")
    .max(TEMP_MAX, "Temperatura inválida")
    .optional(),
  placa_caminhao: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(20, "Máximo 20 caracteres").optional()
  ),
  rodovia: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(100, "Máximo 100 caracteres").optional()
  ),
  km: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(50, "Máximo 50 caracteres").optional()
  ),
  // T-107 — PDF ENG PAV §2.5: campos de dicionário sem regra de negócio.
  umidade_percent: z
    .number({ error: msgTipo("Informe um número") })
    .min(TEOR_MIN, "Umidade deve ser ≥ 0")
    .max(TEOR_MAX, "Umidade deve ser ≤ 100")
    .optional(),
  // `.trim().max().optional()` sozinho NÃO normaliza "" → undefined: o
  // schema-base já aceita string vazia (sem `.min(1)`), então o `.or()`
  // nunca dispara — mesma armadilha documentada em `optionalString` de
  // `lib/pilha/schema.ts`. Preprocess resolve antes do resto da cadeia rodar.
  linha_usinagem: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(60, "Máximo 60 caracteres").optional()
  ),
  nfe_id: z
    .string()
    .trim()
    .guid("NF-e inválida")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  pilha_id: z
    .string()
    .trim()
    .guid("Pilha inválida")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  observacao: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export type LoteFormValues = z.infer<typeof LOTE_FORM_SCHEMA>;

/** Output do insert: mescla form + ids de contexto + status default. */
export interface LoteInsertPayload {
  ticket: string;
  data_usinagem: string; // ISO yyyy-MM-dd
  dosagem_id: string;
  quantidade_usinada_t: number;
  obra_id: string;
  usina?: string | null;
  /** T-Fase1: FK pra usina — alimenta o saldo de estoque de ligante (consumo teórico). */
  usina_id?: string | null;
  teor_ligante_aferido?: number | null;
  teor_rap_aferido?: number | null;
  temperatura_mistura?: number | null;
  temperatura_ambiente?: number | null;
  umidade_percent?: number | null;
  linha_usinagem?: string | null;
  placa_caminhao?: string | null;
  rodovia?: string | null;
  km?: string | null;
  nfe_id?: string | null;
  pilha_id?: string | null;
  observacao?: string | null;
  status: LoteStatus;
}

/**
 * Constrói o payload de insert a partir dos valores validados do form +
 * obra_id (cookie). `status` defaults to 'rascunho' (DB também dá esse
 * default, mas ser explícito evita edge cases com tipos).
 *
 * `tenant_id` é injetado pelo caller (queries.createLote) lendo do JWT via
 * `app_user.tenant_id` — a RLS policy `lote_write` (migration 0003 + 0011)
 * valida que o tenant_id enviado bate com `current_tenant_id()`.
 */
export function buildInsertPayload(
  values: LoteFormValues,
  obraId: string
): LoteInsertPayload {
  return {
    ticket: values.ticket,
    data_usinagem: values.data_usinagem,
    dosagem_id: values.dosagem_id,
    quantidade_usinada_t: values.quantidade_usinada_t,
    obra_id: obraId,
    usina: values.usina ?? null,
    usina_id: values.usina_id ?? null,
    teor_ligante_aferido: values.teor_ligante_aferido ?? null,
    teor_rap_aferido: values.teor_rap_aferido ?? null,
    temperatura_mistura: values.temperatura_mistura ?? null,
    temperatura_ambiente: values.temperatura_ambiente ?? null,
    umidade_percent: values.umidade_percent ?? null,
    linha_usinagem: values.linha_usinagem ?? null,
    placa_caminhao: values.placa_caminhao ?? null,
    rodovia: values.rodovia ?? null,
    km: values.km ?? null,
    nfe_id: values.nfe_id ?? null,
    pilha_id: values.pilha_id ?? null,
    observacao: values.observacao ?? null,
    status: "rascunho",
  };
}

/**
 * Registro de lote retornada pela listagem (T-15) com joins inclusos.
 *
 * Joins:
 *   projeto_dosagem → numero + tipo_ligante + teor_ligante_alvo (projeto)
 *   nota_fiscal     → numero (NF de origem do ligante; pode ser null)
 *
 * `teor_ligante_aferido` e `teor_rap_aferido` vêm do próprio lote (valores
 * de campo/laboratório) — podem ser null enquanto o lote está em rascunho.
 *
 * Colunas da DataTable (spec T-15):
 *   Lote | Data | Dosagem | Teor proj. | Teor afer. | %RAP | Massa | Status
 */
export interface LoteListRow {
  id: string;
  ticket: string;
  data_usinagem: string;
  quantidade_usinada_t: number;
  status: LoteStatus;
  // join projeto_dosagem
  dosagem_id: string;
  dosagem_numero: string;
  tipo_ligante: string;
  teor_ligante_alvo: number;
  // aferidos do lote
  teor_ligante_aferido: number | null;
  teor_rap_aferido: number | null;
  // join nota_fiscal (opcional — lote pode ser rascunho sem NF vinculada)
  nfe_id: string | null;
  nfe_numero: string | null;
  // join estoque_pilha (opcional — lote sem reuso RAP)
  pilha_id: string | null;
  pilha_nome: string | null;
  // auditoria
  observacao: string | null;
  criado_em: string;
  // T-250 fatia 3: lote novo da usina (migration 0136). Lote antigo: tudo nulo.
  codigo?: string | null;
  usina?: string | null;
  /** Aberto/fechado do lote novo, separado do status de qualidade. Nulo no lote antigo. */
  ciclo?: LoteCiclo | null;
}

/**
 * Registro completo de lote para a tela de Detalhe (T-16).
 *
 * Estende `LoteListRow` com os campos que só aparecem no detalhe:
 *   - `usina`, `temperatura_mistura`, `temperatura_ambiente`
 *   - `placa_caminhao`, `rodovia`, `km`
 *   - `atualizado_em`, `criado_por` (auditoria)
 *
 * Os campos que já estão em `LoteListRow` (dosagem/NF/teores/observação) são
 * herdados por reuso — a listagem já mostra o essencial; o detalhe only-fill.
 *
 * `nfe_id` pode ser null (lote rascunho sem NF vinculada); `nfe_numero` é
 * derivado do LEFT JOIN nota_fiscal e também pode ser null.
 */
export interface LoteDetalhe extends LoteListRow {
  temperatura_mistura: number | null;
  temperatura_ambiente: number | null;
  umidade_percent: number | null;
  linha_usinagem: string | null;
  placa_caminhao: string | null;
  rodovia: string | null;
  km: string | null;
  // T-32: FP (Fator de Pagamento) + cenário contratual
  fp_calculado: number | null;
  fp_status: "aprovado" | "aprovado_com_restricao" | "reprovado" | null;
  fp_parametro_limitante: string | null;
  fp_calculado_em: string | null;
  cenario_contratual: "usinagem_aplicacao" | "so_usinagem" | "so_aplicacao";
  atualizado_em: string | null;
  criado_por: string | null;
}

/**
 * Aplicação de CBUQ que consumiu um lote (trilha downstream no Detalhe T-16).
 *
 * **Placeholder T-16 → T-18:** a entidade `aplicacao_cbuq` ainda não tem FK
 * `lote_id` (modelada em T-18 — Migration Pilha). Enquanto T-18 não entra,
 * `listAplicacoesByLote()` retorna `[]` e este tipo é só uma definição de
 * contrato para que a UI já trate o empty state.
 *
 * Quando T-18 modelar a aplicação, este tipo ganha campos reais
 * (ticket/data/quantidade/status/rodovia/km).
 */
export interface LoteAplicacaoVinculada {
  id: string;
  ticket: string;
  status: import("@/lib/domain/types").StatusBadgeStatus;
  data_aplicacao: string;
  /** Toneladas deste lote na aplicação (0197); a aplicação pode ter cargas de outros lotes. */
  quantidade_aplicada_t: number;
  /** Quantos OUTROS lotes a aplicação tem (0 = só este). */
  outros_lotes: number;
}

/**
 * Filtro de status para a listagem (SegmentedControl).
 *
 * Note que `atencao` (status derivado da zona de atenção do motor T-14) NÃO
 * é um filtro persistido — não está no enum do DB. O filtro da listagem só
 * mostra status reais do enum. `atencao` aparece só no detalhe (T-16).
 */
export const LOTE_FILTER_VALUES = ["todos", ...LOTE_STATUSES] as const;
export type LoteFilterValue = (typeof LOTE_FILTER_VALUES)[number];

export const LOTE_FILTER_OPTIONS: { value: LoteFilterValue; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "rascunho", label: "Rascunho" },
  { value: "valido", label: "Válido" },
  { value: "bloqueado", label: "Bloqueado" },
  { value: "liberado", label: "Liberado" },
];

export function isLoteFilterValue(v: string): v is LoteFilterValue {
  return v === "todos" || isLoteStatus(v);
}

/** Mapa LoteStatus → StatusBadgeStatus (1:1 — union já compatível). */
export function toBadgeStatus(status: LoteStatus): StatusBadgeStatus {
  return status;
}

