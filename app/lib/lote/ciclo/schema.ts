import { z } from "@/lib/zod";

/** Tipos e validação do ciclo do lote da usina (T-250 fatia 3). */

export const JUSTIFICATIVA_REABERTURA_MAX = 500;

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

export const ABRIR_LOTE_SCHEMA = z.object({
  usina_id: z.string().guid("Usina inválida."),
  dosagem_id: z.string().guid("Escolha o traço."),
  /** AAAA-MM-DD; vazio = hoje (data de Brasília, no banco). */
  data: z
    .string()
    .trim()
    .transform((v) => v || undefined)
    .refine((v) => v === undefined || DATA_ISO.test(v), "Data inválida.")
    .optional(),
});
export type AbrirLoteValues = z.infer<typeof ABRIR_LOTE_SCHEMA>;

export const REABRIR_LOTE_SCHEMA = z.object({
  lote_id: z.string().guid("Lote inválido."),
  justificativa: z
    .string()
    .trim()
    .min(1, "Informe a justificativa da reabertura.")
    .max(JUSTIFICATIVA_REABERTURA_MAX, `No máximo ${JUSTIFICATIVA_REABERTURA_MAX} caracteres.`),
});

export interface LoteCicloRow {
  id: string;
  codigo: string;
  dataUsinagem: string;
  /** "PD-001 · CAP 50/70" */
  traco: string;
  abertoEm: string | null;
  abertoPor: string | null;
  fechado: boolean;
  fechadoEm: string | null;
  reabertoEm: string | null;
  justificativaReabertura: string | null;
  /** 0 até a fatia 4 (saída por placa). */
  saidas: number;
}
