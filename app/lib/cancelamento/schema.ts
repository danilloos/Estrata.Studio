import { z } from "@/lib/zod";

/** Registros cancelados pela função `cancelar_registro` (migration 0265). Nada é apagado. */
export const TABELAS_CANCELAVEIS = ["fresagem_registro", "transferencia_rap", "estoque_pilha", "jazida", "densidade_obra"] as const;
export type TabelaCancelavel = (typeof TABELAS_CANCELAVEIS)[number];

export const MOTIVO_CANCELAMENTO_MAX = 500;

export const CANCELAR_REGISTRO_SCHEMA = z.object({
  tabela: z.enum(TABELAS_CANCELAVEIS, { error: "Este tipo de registro não pode ser cancelado aqui." }),
  id: z.string().guid("Registro inválido."),
  motivo: z
    .string()
    .trim()
    .min(1, "Informe o motivo do cancelamento.")
    .max(MOTIVO_CANCELAMENTO_MAX, `O motivo aceita até ${MOTIVO_CANCELAMENTO_MAX} caracteres.`),
});

/** Cancelamento gravado na linha; `cancelado_em` nulo = em vigor. */
export interface Cancelamento {
  cancelado_em: string | null;
  cancelamento_motivo: string | null;
}
