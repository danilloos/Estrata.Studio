import { z, msgTipo } from "@/lib/zod";
import { densidade20 } from "@/lib/ligante_conta/schema";

/**
 * Schema Zod do Tanque de Ligante (T-104).
 *
 * Autoridade: migration 0066 (tabela `tanque_ligante`). O nível vem da última
 * medição da conta de ligante (0250), não mais de conta feita com as notas.
 *
 * `tenant_id`/`obra_id`/`usina_id`/`criado_por` não vão no form — a usina já
 * é o contexto da página (drill-down `/usinas/[id]`).
 */

export const TANQUE_LIGANTE_FORM_SCHEMA = z.object({
  ligante_id: z.string().trim().guid("Selecione o ligante"),
  codigo: z.string().trim().min(1, "Informe o código do tanque").max(50),
  capacidade_m3: z
    .number({ error: msgTipo("Capacidade deve ser numérica") })
    .positive("Capacidade deve ser maior que 0"),
  /** A 20 °C: reserva para a carga que chegou sem a densidade do certificado (0253). */
  densidade_estoque_kgm3: densidade20,
  observacao: z
    .string()
    .trim()
    .max(500)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export const DENSIDADE_TANQUE_SCHEMA = z.object({ densidade20 });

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
    densidade_estoque_kgm3: values.densidade_estoque_kgm3,
    observacao: values.observacao ?? null,
  };
}

/** Tanque da usina com o volume da última medição válida da conta. */
export interface TanqueLiganteRow {
  tanque_id: string;
  codigo: string;
  ligante_nome: string;
  ligante_codigo: string;
  capacidade_m3: number;
  ativo: boolean;
  /** Densidade a 20 °C do cadastro, em kg/m³. */
  densidade20: number | null;
  /** Nulo = este tanque não está na última medição. */
  medicao: { volumeM3: number; em: string } | "indisponivel" | null;
}

/** Volume medido em % da capacidade, entre 0 e 100. */
export function nivelPct(volumeM3: number, capacidadeM3: number): number | null {
  return capacidadeM3 > 0 ? Math.max(0, Math.min(100, (volumeM3 / capacidadeM3) * 100)) : null;
}

/** Opção enxuta pra `<select>` de tanque (NfeFormPanel). */
export interface TanqueOption {
  id: string;
  codigo: string;
  usina_id: string;
  ligante_id: string;
}
