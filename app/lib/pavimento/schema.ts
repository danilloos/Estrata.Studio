import { z, msgTipo } from "@/lib/zod";
import {
  TRECHO_BASE_FIELDS,
  buildTrechoInsert,
  type TrechoBaseValues,
  type TrechoInsertPayload,
} from "@/lib/trecho/schema";
import type { TrechoSentido, TrechoPista, TrechoFaixa } from "@/lib/trecho/status";
import { isOneOf } from "@/lib/domain/lista";

/**
 * Schema Zod do Dimensionamento de Pavimento (T-68).
 *
 * Autoridade: supabase/migrations/0035_t68_pavimento_dimensionamento.sql.
 *
 * Escopo redefinido (2026-08-21): sem motor de cálculo — registra o
 * RESULTADO de um dimensionamento feito por fora (Número N + camadas de um
 * projeto estrutural externo), não deriva nada. Vínculo por TRECHO (não
 * obra) — mesmo KM pode ter pista principal e marginal com estruturas
 * diferentes, cada uma seu próprio registro.
 */

// ----------------------------------------------------------------------------
// Catálogo de tipo de camada (admin-editável)
// ----------------------------------------------------------------------------

export const PAVIMENTO_CAMADA_GRUPOS = ["estrutura_pavimento", "revestimento"] as const;
export type PavimentoCamadaGrupo = (typeof PAVIMENTO_CAMADA_GRUPOS)[number];

export const PAVIMENTO_CAMADA_GRUPO_LABEL: Record<PavimentoCamadaGrupo, string> = {
  estrutura_pavimento: "Estrutura do pavimento",
  revestimento: "Revestimento",
};

export function isPavimentoCamadaGrupo(v: string): v is PavimentoCamadaGrupo {
  return isOneOf(PAVIMENTO_CAMADA_GRUPOS, v);
}

export interface PavimentoCamadaTipoRow {
  id: string;
  grupo: PavimentoCamadaGrupo;
  nome: string;
  ordem: number;
  ativo: boolean;
}

export const PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA = z.object({
  grupo: z.string().trim().refine(isPavimentoCamadaGrupo, "Grupo inválido"),
  nome: z.string().trim().min(1, "Nome é obrigatório").max(120),
  ordem: z.coerce.number().int().min(0).default(0),
  ativo: z.coerce.boolean().default(true),
});
export type PavimentoCamadaTipoFormValues = z.infer<typeof PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA>;

// ----------------------------------------------------------------------------
// Dimensionamento — form (TRECHO_BASE_FIELDS + campos próprios + camadas)
// ----------------------------------------------------------------------------

const CAMADA_LINHA_SCHEMA = z.object({
  tipo_id: z.string().trim().guid("Selecione um tipo de camada"),
  espessura_cm: z
    .number({ error: msgTipo("Espessura deve ser numérica") })
    .positive("Espessura deve ser maior que 0")
    .max(500, "Espessura máxima: 500 cm"),
});
export type PavimentoCamadaLinhaValues = z.infer<typeof CAMADA_LINHA_SCHEMA>;

function trechoKmRefine(d: { km_inicial: number; km_final: number }): boolean {
  return d.km_final >= d.km_inicial;
}

export const PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA = TRECHO_BASE_FIELDS.extend({
  numero_n: z
    .number({ error: msgTipo("Número N deve ser numérico") })
    .positive("Número N deve ser maior que 0"),
  numero_referencia: z
    .string()
    .trim()
    .min(1, "Informe o número da prancha ou projeto de referência")
    .max(120),
  projetista_nome: z.string().trim().min(1, "Informe o nome da projetista").max(160),
  observacao: z
    .string()
    .trim()
    .max(500, "Máximo 500 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  ativo: z.coerce.boolean().default(true),
  camadas: z.array(CAMADA_LINHA_SCHEMA).min(1, "Adicione ao menos 1 camada"),
}).refine(trechoKmRefine, {
  message: "KM final deve ser maior ou igual ao inicial",
  path: ["km_final"],
});

export type PavimentoDimensionamentoFormValues = z.infer<
  typeof PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA
>;

// ----------------------------------------------------------------------------
// Payloads de insert
// ----------------------------------------------------------------------------

export interface PavimentoCamadaInsertPayload {
  tipo_id: string;
  espessura_cm: number;
  ordem: number;
}

export function buildCamadasInsert(
  values: PavimentoDimensionamentoFormValues
): PavimentoCamadaInsertPayload[] {
  return values.camadas.map((c, i) => ({
    tipo_id: c.tipo_id,
    espessura_cm: c.espessura_cm,
    ordem: i,
  }));
}

// Reexport — o form/actions só precisam importar de "@/lib/pavimento/schema".
export { buildTrechoInsert };
export type { TrechoBaseValues, TrechoInsertPayload };

// ----------------------------------------------------------------------------
// Tipos de leitura (queries → UI)
// ----------------------------------------------------------------------------

export interface PavimentoDimensionamentoListRow {
  id: string;
  numero_n: number;
  numero_referencia: string;
  projetista_nome: string;
  ativo: boolean;
  criado_em: string;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: TrechoSentido;
  pista: TrechoPista;
  /** Nulo quando não há trecho ou ele não tem faixa: a consulta não inventa uma. */
  faixa: TrechoFaixa | null;
  camadas_count: number;
}

export interface PavimentoCamadaDetalheRow {
  id: string;
  tipo_id: string;
  tipo_nome: string;
  tipo_grupo: PavimentoCamadaGrupo;
  espessura_cm: number;
  ordem: number;
}

export interface PavimentoDimensionamentoDetalheRow {
  id: string;
  numero_n: number;
  numero_referencia: string;
  projetista_nome: string;
  observacao: string | null;
  ativo: boolean;
  criado_em: string;
  trecho_id: string;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: TrechoSentido;
  pista: TrechoPista;
  /** Nulo quando não há trecho ou ele não tem faixa: a consulta não inventa uma. */
  faixa: TrechoFaixa | null;
  latitude: number;
  longitude: number;
  camadas: PavimentoCamadaDetalheRow[];
}
