/**
 * Schema Zod do Estudo de Concreto / Traço (T-71 — ambiente de Estudo).
 *
 * Autoridade: supabase/migrations/0028_t71_estudos.sql (tabela `estudo_concreto`).
 * Mestre por PROJETO (concessão) — espelha `projeto_dosagem`. Campos alvo
 * alinhados às fichas FE07/FE08 (T-67): fck/fctm de projeto.
 */

import { z } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";

const numericOptional = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .transform((v) => (v ? Number(v.replace(",", ".")) : null))
  .refine((v) => v === null || Number.isFinite(v), "Valor numérico inválido");

export const ESTUDO_CONCRETO_FORM_SCHEMA = z.object({
  numero: z.string().trim().min(1, "Número é obrigatório").max(60),
  tipo_concreto: optionalString(150),
  fck_alvo_mpa: numericOptional,
  fctm_alvo_mpa: numericOptional,
  consumo_cimento_alvo_kgm3: numericOptional,
  abatimento_alvo_mm: numericOptional,
  relacao_agua_cimento_alvo: numericOptional,
  observacao: optionalString(500),
  ativo: z.coerce.boolean().default(true),
});

export type EstudoConcretoFormValues = z.infer<typeof ESTUDO_CONCRETO_FORM_SCHEMA>;

export interface EstudoConcretoListRow {
  id: string;
  numero: string;
  tipo_concreto: string | null;
  fck_alvo_mpa: number | null;
  fctm_alvo_mpa: number | null;
  ativo: boolean;
}

export interface EstudoConcretoDetalheRow extends EstudoConcretoListRow {
  consumo_cimento_alvo_kgm3: number | null;
  abatimento_alvo_mm: number | null;
  relacao_agua_cimento_alvo: number | null;
  observacao: string | null;
  criado_em: string;
}
