import { z, msgTipo } from "@/lib/zod";

/**
 * Schema Zod do Estoque de Ligante (Fase 1 do plano dos 5 módulos).
 *
 * Autoridade: supabase/migrations/0036_fase1_estoque_ligante.sql
 * (`vw_estoque_ligante_saldo` + tabela `ligante_ajuste_estoque`).
 *
 * Saldo = entradas (NF-e) − saída teórica (lotes × teor_ligante_alvo) +
 * ajuste manual. `usina_id`/`ligante_id` são opcionais em NF-e/lote/dosagem
 * — registros sem eles simplesmente não entram na soma (degradação graciosa).
 */

export interface EstoqueLiganteRow {
  usina_id: string;
  usina_nome: string;
  ligante_id: string;
  ligante_nome: string;
  ligante_codigo: string;
  saldo_t: number;
}

/** Modo do ajuste — UI pede um número sempre positivo + o sinal via modo. */
export const AJUSTE_ESTOQUE_MODOS = ["entrada", "saida"] as const;
export type AjusteEstoqueModo = (typeof AJUSTE_ESTOQUE_MODOS)[number];

export const AJUSTE_ESTOQUE_MODO_LABEL: Record<AjusteEstoqueModo, string> = {
  entrada: "Entrada extra (sobra/inventário)",
  saida: "Perda / saída",
};

export const AJUSTE_ESTOQUE_FORM_SCHEMA = z.object({
  usina_id: z.string().trim().guid("Selecione a usina"),
  ligante_id: z.string().trim().guid("Selecione o ligante"),
  /** T-104: tanque específico afetado pelo ajuste — opcional (ajuste pode
   *  ser do estoque da usina como um todo, sem discriminar por tanque). */
  tanque_id: z
    .string()
    .trim()
    .guid("Tanque inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  modo: z.enum(AJUSTE_ESTOQUE_MODOS),
  quantidade_t: z
    .number({ error: msgTipo("Quantidade deve ser numérica") })
    .positive("Quantidade deve ser maior que 0"),
  motivo: z.string().trim().min(1, "Informe o motivo do ajuste").max(500),
});

export type AjusteEstoqueFormValues = z.infer<typeof AJUSTE_ESTOQUE_FORM_SCHEMA>;

export interface AjusteEstoqueInsertPayload {
  obra_id: string;
  usina_id: string;
  ligante_id: string;
  tanque_id: string | null;
  quantidade_t: number;
  motivo: string;
}

/** Converte o form (número sempre positivo + modo) no delta assinado do DB. */
export function buildAjusteEstoqueInsert(
  values: AjusteEstoqueFormValues,
  obraId: string
): AjusteEstoqueInsertPayload {
  return {
    obra_id: obraId,
    usina_id: values.usina_id,
    ligante_id: values.ligante_id,
    tanque_id: values.tanque_id ?? null,
    quantidade_t: values.modo === "saida" ? -Math.abs(values.quantidade_t) : Math.abs(values.quantidade_t),
    motivo: values.motivo,
  };
}
