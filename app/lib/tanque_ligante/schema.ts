import { z, msgTipo } from "@/lib/zod";

/**
 * Schema Zod do Tanque de Ligante (T-104).
 *
 * Autoridade: supabase/migrations/0066_tanque_ligante.sql (tabela
 * `tanque_ligante` + `vw_estoque_tanque_saldo`).
 *
 * `tenant_id`/`obra_id`/`usina_id`/`criado_por` não vão no form — a usina já
 * é o contexto da página (drill-down `/usinas/[id]`, mesmo padrão de
 * `AjusteLiganteFormPanel`).
 */

export const TANQUE_LIGANTE_FORM_SCHEMA = z.object({
  ligante_id: z.string().trim().guid("Selecione o ligante"),
  codigo: z.string().trim().min(1, "Informe o código do tanque").max(50),
  capacidade_m3: z
    .number({ error: msgTipo("Capacidade deve ser numérica") })
    .positive("Capacidade deve ser maior que 0"),
  densidade_estoque_kgm3: z
    .number({ error: msgTipo("Densidade deve ser numérica") })
    .positive("Densidade deve ser maior que 0")
    .optional(),
  observacao: z
    .string()
    .trim()
    .max(500)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export type TanqueLiganteFormValues = z.infer<typeof TANQUE_LIGANTE_FORM_SCHEMA>;

export interface TanqueLiganteInsertPayload {
  obra_id: string;
  usina_id: string;
  ligante_id: string;
  codigo: string;
  capacidade_m3: number;
  densidade_estoque_kgm3: number | null;
  observacao: string | null;
}

export function buildTanqueLiganteInsert(
  values: TanqueLiganteFormValues,
  obraId: string,
  usinaId: string
): TanqueLiganteInsertPayload {
  return {
    obra_id: obraId,
    usina_id: usinaId,
    ligante_id: values.ligante_id,
    codigo: values.codigo,
    capacidade_m3: values.capacidade_m3,
    densidade_estoque_kgm3: values.densidade_estoque_kgm3 ?? null,
    observacao: values.observacao ?? null,
  };
}

/** Linha de `vw_estoque_tanque_saldo` — saldo/nível calculados, não persistidos. */
export interface TanqueLiganteRow {
  tanque_id: string;
  usina_id: string;
  usina_nome: string;
  codigo: string;
  ligante_id: string;
  ligante_nome: string;
  ligante_codigo: string;
  capacidade_m3: number;
  densidade_estoque_kgm3: number | null;
  ativo: boolean;
  saldo_t: number;
  /** null quando densidade_estoque_kgm3 não foi configurada. */
  nivel_m3: number | null;
}

/** `nivel_m3 / capacidade_m3 * 100`, clampado em [0, 100]. `null` sem densidade. */
export function calcNivelPct(row: Pick<TanqueLiganteRow, "nivel_m3" | "capacidade_m3">): number | null {
  if (row.nivel_m3 === null || row.capacidade_m3 <= 0) return null;
  return Math.max(0, Math.min(100, (row.nivel_m3 / row.capacidade_m3) * 100));
}

/** Opção enxuta pra `<select>` de tanque (NfeFormPanel / AjusteLiganteFormPanel). */
export interface TanqueOption {
  id: string;
  codigo: string;
  usina_id: string;
  ligante_id: string;
}
