import { z } from "@/lib/zod";
import { MAX_RESERVA_POR_VEZ, MOTIVO_ANULACAO_MAX } from "@/lib/domain/testemunho/reserva";

const MSG_QUANTIDADE = `Informe de 1 a ${MAX_RESERVA_POR_VEZ} códigos.`;

/** Reserva de códigos: o formulário manda texto. Inteiro de 1 a 50. */
export const RESERVA_SCHEMA = z.object({
  quantidade: z
    .string({ error: MSG_QUANTIDADE })
    .trim()
    .regex(/^\d+$/, MSG_QUANTIDADE)
    .transform(Number)
    .pipe(z.number().int().min(1, MSG_QUANTIDADE).max(MAX_RESERVA_POR_VEZ, MSG_QUANTIDADE)),
});

/** Anulação: reserva (identificador) e motivo escrito, obrigatório. */
export const ANULACAO_SCHEMA = z.object({
  reservaId: z.string().guid("Código reservado não identificado."),
  motivo: z
    .string({ error: "Informe o motivo da anulação." })
    .trim()
    .min(1, "Informe o motivo da anulação.")
    .max(MOTIVO_ANULACAO_MAX, `O motivo pode ter até ${MOTIVO_ANULACAO_MAX} caracteres.`),
});
