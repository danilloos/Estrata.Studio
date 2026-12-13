import { z } from "@/lib/zod";

/**
 * T-73 — Plano de Controle Tecnológico (PCT).
 *
 * Regra de amostragem por `fe_code`, cascata tenant→obra (ver migration
 * 0034). `obra_id: null` = default do tenant; preenchido = override local.
 * Regra é flexível: `quantidade_fixa` OU `frequencia_valor`+`frequencia_unidade`
 * — cobre tanto "32 exemplares por trecho" quanto "1 a cada 5.000 m²".
 */

export const FREQUENCIA_UNIDADES = ["m2", "m3", "t", "dia"] as const;
export type FrequenciaUnidade = (typeof FREQUENCIA_UNIDADES)[number];

export const FREQUENCIA_UNIDADE_LABEL: Record<FrequenciaUnidade, string> = {
  m2: "m²",
  m3: "m³",
  t: "toneladas",
  dia: "dia",
};

export interface PlanoControleRow {
  id: string;
  obra_id: string | null;
  fe_code: string;
  quantidade_fixa: number | null;
  frequencia_valor: number | null;
  frequencia_unidade: FrequenciaUnidade | null;
  contrato_ref: string | null;
}

export const planoControleFormSchema = z
  .object({
    obra_id: z.string().guid().nullable(),
    fe_code: z.string().trim().min(1, "Selecione um FE"),
    quantidade_fixa: z.number().int().positive().nullable(),
    frequencia_valor: z.number().positive().nullable(),
    frequencia_unidade: z.enum(FREQUENCIA_UNIDADES).nullable(),
    contrato_ref: z
      .string()
      .trim()
      .max(120, "Referência muito longa")
      .or(z.literal(""))
      .transform((v) => (v === "" ? null : v))
      .nullable(),
  })
  .refine(
    (v) => v.quantidade_fixa != null || (v.frequencia_valor != null && v.frequencia_unidade != null),
    { message: "Informe quantidade fixa ou frequência (valor + unidade)", path: ["quantidade_fixa"] }
  )
  .refine((v) => (v.frequencia_valor == null) === (v.frequencia_unidade == null), {
    message: "Frequência exige valor e unidade juntos",
    path: ["frequencia_unidade"],
  });

export type PlanoControleFormValues = z.infer<typeof planoControleFormSchema>;
