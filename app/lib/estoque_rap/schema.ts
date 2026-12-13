import { z, msgTipo } from "@/lib/zod";
import { AJUSTE_ESTOQUE_MODOS } from "@/lib/estoque_ligante/schema";

/**
 * Schema Zod do Estoque de RAP (T-97/T-98).
 *
 * Autoridade: supabase/migrations/0058 (ledger `rap_ajuste_estoque` +
 * view `vw_estoque_rap_saldo`). RAP não tem variantes de material — o
 * ajuste é só quantidade + motivo (sem FK de material, unlike ligante).
 *
 * Reusa os modos de entrada/saída do ajuste de ligante (mesma UX: número
 * sempre positivo + modo que define o sinal do delta).
 */

export interface EstoqueRapRow {
  usina_id: string;
  usina_nome: string;
  saldo_m3: number;
}

export type AjusteRapModo = (typeof AJUSTE_ESTOQUE_MODOS)[number];

export const AJUSTE_RAP_FORM_SCHEMA = z.object({
  modo: z.enum(AJUSTE_ESTOQUE_MODOS),
  quantidade_m3: z
    .number({ error: msgTipo("Quantidade deve ser numérica") })
    .positive("Quantidade deve ser maior que 0"),
  motivo: z.string().trim().min(1, "Informe o motivo do ajuste").max(500),
});

export type AjusteRapFormValues = z.infer<typeof AJUSTE_RAP_FORM_SCHEMA>;

export interface AjusteRapInsertPayload {
  obra_id: string;
  usina_id: string;
  quantidade_m3: number;
  motivo: string;
}

/** Converte o form (número sempre positivo + modo) no delta assinado do DB. */
export function buildAjusteRapInsert(
  values: AjusteRapFormValues,
  obraId: string,
  usinaId: string
): AjusteRapInsertPayload {
  return {
    obra_id: obraId,
    usina_id: usinaId,
    quantidade_m3:
      values.modo === "saida"
        ? -Math.abs(values.quantidade_m3)
        : Math.abs(values.quantidade_m3),
    motivo: values.motivo,
  };
}
