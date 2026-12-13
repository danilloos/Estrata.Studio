import { z, msgTipo } from "@/lib/zod";
import { isOneOf } from "@/lib/domain/lista";

/**
 * Schema Zod de Segmento homogêneo (Fase 7, 2026-08-25) — mirror do par
 * trecho(mestre)/segmento(filho) do Estrata.studio.
 *
 * Autoridade: `supabase/migrations/0052_trecho_segmento.sql`.
 *
 * `km_ref_inicial`/`km_ref_final` são texto livre (sem grade fixa de 10m —
 * decisão confirmada com o usuário 2026-08-25 (2)); `km_num_*` é calculado
 * no banco via regex (STORED) e só aparece na leitura, nunca no form.
 */

export const SEGMENTO_TIPOS_PISTA = ["dupla", "simples"] as const;
export type SegmentoTipoPista = (typeof SEGMENTO_TIPOS_PISTA)[number];

export const SEGMENTO_TIPO_PISTA_LABEL: Record<SegmentoTipoPista, string> = {
  dupla: "Pista dupla",
  simples: "Pista simples",
};

export function isSegmentoTipoPista(v: string): v is SegmentoTipoPista {
  return isOneOf(SEGMENTO_TIPOS_PISTA, v);
}

export const SEGMENTO_CADASTRO_SCHEMA = z.object({
  trecho_id: z.string().trim().guid("Selecione um trecho"),
  ordem: z
    .number({ error: msgTipo("Ordem deve ser numérica") })
    .int("Deve ser um número inteiro")
    .min(1, "Ordem deve ser ≥ 1"),
  km_ref_inicial: z
    .string()
    .trim()
    .min(1, "KM inicial é obrigatório")
    .max(40, "Máximo 40 caracteres"),
  km_ref_final: z
    .string()
    .trim()
    .min(1, "KM final é obrigatório")
    .max(40, "Máximo 40 caracteres"),
  tipo_pista: z
    .string()
    .trim()
    .min(1, "Tipo de pista é obrigatório")
    .refine(isSegmentoTipoPista, "Tipo de pista inválido"),
  previsao_duplicacao: z.boolean().default(false),
  marginal_sul_existe: z.boolean().default(false),
  marginal_norte_existe: z.boolean().default(false),
  previsao_marginal_sul: z.boolean().default(false),
  previsao_marginal_norte: z.boolean().default(false),
});

export type SegmentoCadastroValues = z.infer<typeof SEGMENTO_CADASTRO_SCHEMA>;

export interface SegmentoInsertPayload {
  trecho_id: string;
  ordem: number;
  km_ref_inicial: string;
  km_ref_final: string;
  tipo_pista: SegmentoTipoPista;
  previsao_duplicacao: boolean;
  marginal_sul_existe: boolean;
  marginal_norte_existe: boolean;
  previsao_marginal_sul: boolean;
  previsao_marginal_norte: boolean;
  obra_id: string;
}

/** Constrói payload de insert para `segmento` a partir dos valores do form. */
export function buildSegmentoInsert(
  values: SegmentoCadastroValues,
  obraId: string
): SegmentoInsertPayload {
  return {
    trecho_id: values.trecho_id,
    ordem: values.ordem,
    km_ref_inicial: values.km_ref_inicial,
    km_ref_final: values.km_ref_final,
    tipo_pista: values.tipo_pista as SegmentoTipoPista,
    previsao_duplicacao: values.previsao_duplicacao,
    marginal_sul_existe: values.marginal_sul_existe,
    marginal_norte_existe: values.marginal_norte_existe,
    previsao_marginal_sul: values.previsao_marginal_sul,
    previsao_marginal_norte: values.previsao_marginal_norte,
    obra_id: obraId,
  };
}

export interface SegmentoRow {
  id: string;
  trecho_id: string;
  ordem: number;
  km_ref_inicial: string;
  km_num_inicial: number | null;
  km_ref_final: string;
  km_num_final: number | null;
  tipo_pista: SegmentoTipoPista;
  previsao_duplicacao: boolean;
  marginal_sul_existe: boolean;
  marginal_norte_existe: boolean;
  previsao_marginal_sul: boolean;
  previsao_marginal_norte: boolean;
  criado_em: string;
}
