/**
 * Schema Zod do Estudo de Solo (T-71 — ambiente de Estudo).
 *
 * Autoridade: supabase/migrations/0028_t71_estudos.sql (tabela `estudo_solo`).
 * Mestre por PROJETO (concessão) — espelha `projeto_dosagem` (T-Fase2).
 */

import { z } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";

export const ESTUDO_SOLO_TIPOS_FONTE = ["jazida", "pedreira", "emprestimo"] as const;
export type EstudoSoloTipoFonte = (typeof ESTUDO_SOLO_TIPOS_FONTE)[number];

export const ESTUDO_SOLO_TIPO_FONTE_LABEL: Readonly<Record<EstudoSoloTipoFonte, string>> =
  Object.freeze({
    jazida: "Jazida",
    pedreira: "Pedreira",
    emprestimo: "Empréstimo",
  });

const numericOptional = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .transform((v) => (v ? Number(v.replace(",", ".")) : null))
  .refine((v) => v === null || Number.isFinite(v), "Valor numérico inválido");

export const ESTUDO_SOLO_FORM_SCHEMA = z.object({
  numero: z.string().trim().min(1, "Número é obrigatório").max(60),
  tipo_fonte: z.enum(ESTUDO_SOLO_TIPOS_FONTE),
  nome_fonte: z.string().trim().min(1, "Nome da fonte é obrigatório").max(200),
  // Fase 5 (mig 0042): vínculo opcional com a jazida cadastrada — vira FK
  // `estudo_solo.jazida_id`. Vazio = fonte apenas textual (legado).
  jazida_id: z
    .string()
    .trim()
    .guid("Jazida inválida")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  material_tipo: optionalString(150),
  isc_alvo: numericOptional,
  teor_umidade_otima_alvo: numericOptional,
  densidade_maxima_seca_alvo: numericOptional,
  expansao_max_alvo: numericOptional,
  observacao: optionalString(500),
  ativo: z.coerce.boolean().default(true),
});

export type EstudoSoloFormValues = z.infer<typeof ESTUDO_SOLO_FORM_SCHEMA>;

export interface EstudoSoloListRow {
  id: string;
  numero: string;
  tipo_fonte: EstudoSoloTipoFonte;
  nome_fonte: string;
  isc_alvo: number | null;
  ativo: boolean;
}

export interface EstudoSoloDetalheRow extends EstudoSoloListRow {
  material_tipo: string | null;
  jazida_id: string | null;
  teor_umidade_otima_alvo: number | null;
  densidade_maxima_seca_alvo: number | null;
  expansao_max_alvo: number | null;
  observacao: string | null;
  criado_em: string;
}
