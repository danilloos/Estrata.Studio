import { z, msgTipo } from "@/lib/zod";

/**
 * Schema Zod do Estoque de RAP (T-97/T-98).
 *
 * Autoridade: supabase/migrations/0058 (ledger `rap_ajuste_estoque` +
 * view `vw_estoque_rap_saldo`). RAP não tem variantes de material — o
 * ajuste é só quantidade + motivo.
 */

/** Modo do ajuste: a tela pede um número sempre positivo; o modo define o sinal do delta. */
export const AJUSTE_ESTOQUE_MODOS = ["entrada", "saida"] as const;
export type AjusteEstoqueModo = (typeof AJUSTE_ESTOQUE_MODOS)[number];

export const AJUSTE_ESTOQUE_MODO_LABEL: Record<AjusteEstoqueModo, string> = {
  entrada: "Entrada extra (sobra/inventário)",
  saida: "Perda / saída",
};

export interface EstoqueRapRow {
  usina_id: string;
  usina_nome: string;
  saldo_t: number;
  /** Alguma parcela do saldo ainda usa a densidade da literatura. */
  estimado: boolean;
}

export const AJUSTE_RAP_FORM_SCHEMA = z.object({
  modo: z.enum(AJUSTE_ESTOQUE_MODOS),
  quantidade_t: z
    .number({ error: msgTipo("Quantidade deve ser numérica") })
    .positive("Quantidade deve ser maior que 0"),
  motivo: z.string().trim().min(1, "Informe o motivo do ajuste").max(500),
});

export type AjusteRapFormValues = z.infer<typeof AJUSTE_RAP_FORM_SCHEMA>;

export interface AjusteRapInsertPayload {
  obra_id: string;
  usina_id: string;
  quantidade_t: number;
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
    quantidade_t: values.modo === "saida" ? -Math.abs(values.quantidade_t) : Math.abs(values.quantidade_t),
    motivo: values.motivo,
  };
}
