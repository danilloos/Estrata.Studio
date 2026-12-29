import { z } from "@/lib/zod";
import { MAX_RESERVA_POR_VEZ, MOTIVO_ANULACAO_MAX } from "@/lib/domain/testemunho/reserva";
import { MOTIVO_REABERTURA_MAX } from "@/lib/domain/testemunho/extracao";
import { hojeLocal, isIsoDate } from "@/lib/domain/format";
import { MAX_CAIXAS, MAX_TESTEMUNHOS, MOTIVO_ENVIO_MAX, OBSERVACAO_MAX, TRANSPORTADO_POR_MAX } from "@/lib/domain/testemunho/envio";
import { DECISOES_PECA, MOTIVO_EVENTO_MAX } from "@/lib/domain/testemunho/laudo";
import { SITUACOES_PECA } from "@/lib/domain/testemunho/recebimento";

const MSG_MOTIVO_REABERTURA = "Informe o motivo da reabertura.";

/** Reabertura de testemunho extraído: motivo escrito, obrigatório (0232). */
export const REABERTURA_SCHEMA = z.object({
  motivo: z
    .string({ error: MSG_MOTIVO_REABERTURA })
    .trim()
    .min(1, MSG_MOTIVO_REABERTURA)
    .max(MOTIVO_REABERTURA_MAX, `O motivo da reabertura pode ter até ${MOTIVO_REABERTURA_MAX} caracteres.`),
});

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

const MSG_MOTIVO_ENVIO = "Informe o motivo.";
const motivoEnvio = z
  .string({ error: MSG_MOTIVO_ENVIO })
  .trim()
  .min(1, MSG_MOTIVO_ENVIO)
  .max(MOTIVO_ENVIO_MAX, `O motivo pode ter até ${MOTIVO_ENVIO_MAX} caracteres.`);
const MSG_PECAS = "Marque ao menos um testemunho.";
const MSG_PECAS_INVALIDAS = `Envie de 1 a ${MAX_TESTEMUNHOS} testemunhos, sem repetir, em caixas de 1 a ${MAX_CAIXAS}.`;

/** Despacho de envio ao laboratório (0244). A tela usa o mesmo esquema antes de abrir o resumo. */
export const DESPACHO_SCHEMA = z.object({
  laboratorioId: z.string().guid("Escolha o laboratório de destino."),
  data: z
    .string()
    .refine(isIsoDate, "Informe a data do envio.")
    .refine((d) => d <= hojeLocal(), "A data do envio não pode ser futura."),
  transportadoPor: z
    .string()
    .trim()
    .min(1, "Informe quem leva as peças.")
    .max(TRANSPORTADO_POR_MAX, `Use até ${TRANSPORTADO_POR_MAX} caracteres.`),
  observacao: z.string().trim().max(OBSERVACAO_MAX, `A observação pode ter até ${OBSERVACAO_MAX} caracteres.`),
  pecas: z
    .array(z.object({ sondagemId: z.string().guid(MSG_PECAS_INVALIDAS), caixa: z.number(MSG_PECAS_INVALIDAS).int(MSG_PECAS_INVALIDAS).min(1, MSG_PECAS_INVALIDAS).max(MAX_CAIXAS, MSG_PECAS_INVALIDAS) }))
    .min(1, MSG_PECAS)
    .max(MAX_TESTEMUNHOS, MSG_PECAS_INVALIDAS)
    .refine((p) => new Set(p.map((x) => x.sondagemId)).size === p.length, MSG_PECAS_INVALIDAS),
});
export type DespachoValores = z.infer<typeof DESPACHO_SCHEMA>;

export const CANCELAMENTO_ENVIO_SCHEMA = z.object({ envioId: z.string().guid("Envio não identificado."), motivo: motivoEnvio });
export const RETIRADA_ENVIO_SCHEMA = CANCELAMENTO_ENVIO_SCHEMA.extend({ sondagemId: z.string().guid("Testemunho não identificado.") });

/** Conferência de um testemunho no laboratório (0245). O motivo só é exigido na correção, e quem sabe disso é o banco. */
export const RECEBIMENTO_SCHEMA = z.object({
  envioId: z.string().guid("Envio não identificado."),
  sondagemId: z.string().guid("Testemunho não identificado."),
  situacao: z.enum(SITUACOES_PECA, "Escolha como a peça chegou."),
  porQr: z.boolean(),
  observacao: z.string().trim().max(OBSERVACAO_MAX, `A observação pode ter até ${OBSERVACAO_MAX} caracteres.`),
  motivo: z.string().trim().max(MOTIVO_ENVIO_MAX, `O motivo pode ter até ${MOTIVO_ENVIO_MAX} caracteres.`),
});
export type RecebimentoValores = z.infer<typeof RECEBIMENTO_SCHEMA>;

export const CIENCIA_SCHEMA = z.object({ envioId: z.string().guid("Envio não identificado."), recebimentoId: z.string().guid("Registro não identificado.") });

const MSG_MOTIVO_EVENTO = `O motivo pode ter até ${MOTIVO_EVENTO_MAX} caracteres.`;

/** Decisão do gestor sobre a peça danificada (0246). */
export const DECISAO_SCHEMA = CIENCIA_SCHEMA.extend({
  decisao: z.enum(DECISOES_PECA, "Escolha ensaiar assim mesmo ou pedir nova extração."),
  motivo: z.string().trim().min(1, "Escreva o motivo da decisão.").max(MOTIVO_EVENTO_MAX, MSG_MOTIVO_EVENTO),
});

/** Marca de não ensaiar (com motivo) ou volta a ensaiar (motivo opcional) de uma camada (0246). */
export const CAMADA_ENSAIAR_SCHEMA = z
  .object({
    sondagemId: z.string().guid("Testemunho não identificado."),
    camadaId: z.string().guid("Camada não identificada."),
    ensaiar: z.boolean(),
    motivo: z.string().trim().max(MOTIVO_EVENTO_MAX, MSG_MOTIVO_EVENTO),
  })
  .refine((v) => v.ensaiar || v.motivo !== "", { message: "Escreva o motivo de não ensaiar.", path: ["motivo"] });
