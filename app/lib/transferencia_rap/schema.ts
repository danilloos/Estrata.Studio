import { z, msgTipo } from "@/lib/zod";
import { PLACA_REGEX, PLACA_MENSAGEM, normalizarPlaca } from "@/lib/domain/placa";

/**
 * Schema Zod de Transferência de RAP (T-98 — cluster Usina/RAP/Dosagem).
 *
 * Autoridade: supabase/migrations/0059_estoque_rap_ledger.sql
 * (`transferencia_rap`). Cobre o único caminho de entrada de RAP numa usina
 * que não tem registro automático: material que já estava numa pilha de
 * estrada (depositado por uma fresagem anterior) e foi levado por outro
 * caminhão, outro dia, até a usina. O caminho "direto da obra" já é coberto
 * pelo form de Fresagem (T-96), não duplicar aqui.
 *
 * Placa do caminhão: mesma validação de `lib/fresagem/schema.ts`.
 */

export const TRANSFERENCIA_RAP_FORM_SCHEMA = z.object({
  pilha_origem_id: z.string().trim().guid("Selecione a pilha de origem"),
  usina_destino_id: z.string().trim().guid("Selecione a usina de destino"),
  data: z
    .string()
    .trim()
    .min(1, "Data é obrigatória")
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), "Use o formato AAAA-MM-DD"),
  hora: z
    .string()
    .trim()
    .min(1, "Hora é obrigatória")
    .regex(/^\d{2}:\d{2}$/, "Use o formato HH:MM"),
  volume_m3: z
    .number({ error: msgTipo("Volume deve ser numérico") })
    .positive("Volume deve ser > 0")
    .max(100_000, "Volume máximo: 100.000 m³"),
  placa_caminhao: z
    .string()
    .transform(normalizarPlaca)
    .refine((p) => PLACA_REGEX.test(p), PLACA_MENSAGEM),
  observacao: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
});

export type TransferenciaRapFormValues = z.infer<typeof TRANSFERENCIA_RAP_FORM_SCHEMA>;

export interface TransferenciaRapInsertPayload {
  pilha_origem_id: string;
  usina_destino_id: string;
  data: string;
  hora: string;
  volume_m3: number;
  placa_caminhao: string;
  observacao: string | null;
  obra_id: string;
}

export function buildTransferenciaRapInsert(
  values: TransferenciaRapFormValues,
  obraId: string
): TransferenciaRapInsertPayload {
  return {
    pilha_origem_id: values.pilha_origem_id,
    usina_destino_id: values.usina_destino_id,
    data: values.data,
    hora: values.hora,
    volume_m3: values.volume_m3,
    placa_caminhao: values.placa_caminhao,
    observacao: values.observacao ?? null,
    obra_id: obraId,
  };
}

/** Row da listagem — junta `transferencia_rap` + nome da pilha de origem + nome da usina. */
export interface TransferenciaRapRow {
  id: string;
  data: string;
  hora: string | null;
  pilha_origem_nome: string;
  usina_destino_nome: string;
  volume_m3: number;
  placa_caminhao: string;
  observacao: string | null;
  criado_em: string;
}
