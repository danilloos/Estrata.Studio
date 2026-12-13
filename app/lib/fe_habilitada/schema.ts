import { z } from "@/lib/zod";

/**
 * Habilitação de FE por cliente/obra (P3 da fila viva) — cascata
 * tenant→obra, mesmo padrão de `lib/limite_aceite/`.
 *
 * Autoridade: supabase/migrations/0060_fe_habilitada.sql + este schema.
 *
 * Ausência de linha para um `fe_code` = HABILITADA (opt-out, não opt-in) —
 * `resolverFeHabilitada` nunca lança e nunca retorna algo diferente de
 * true/false.
 */

export const FE_CODE_REGEX = /^FE[0-9]{2}$/;

export const FE_HABILITADA_INPUT_SCHEMA = z.object({
  obraId: z.string().guid().nullable(),
  feCode: z.string().regex(FE_CODE_REGEX, "Código de FE inválido"),
  habilitada: z.boolean(),
});

export type FeHabilitadaInput = z.infer<typeof FE_HABILITADA_INPUT_SCHEMA>;

export interface FeHabilitadaRow {
  id: string;
  tenant_id: string;
  obra_id: string | null;
  fe_code: string;
  habilitada: boolean;
  criado_em: string;
  atualizado_em: string;
}

/**
 * Resolve a cascata tenant→obra pra um `fe_code`: override da obra vence;
 * sem nenhuma linha configurada → habilitada (default opt-out — não
 * quebra tenant nenhum até alguém desligar algo explicitamente).
 */
export function resolverFeHabilitada(
  feCode: string,
  rows: Pick<FeHabilitadaRow, "fe_code" | "obra_id" | "habilitada">[],
  obraId: string | null
): boolean {
  const doFe = rows.filter((r) => r.fe_code === feCode);
  const override = obraId != null ? doFe.find((r) => r.obra_id === obraId) : undefined;
  const escolhido = override ?? doFe.find((r) => r.obra_id === null);
  return escolhido ? escolhido.habilitada : true;
}
