/**
 * Schema do caminhão (T-250 fatia 2).
 * Autoridade: supabase/migrations/0130_t250_caminhao.sql (+ 0133: empreiteira habilitada).
 */

import { z } from "zod";
import { optionalString } from "@/lib/form/optional-string";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import { PLACA_REGEX, PLACA_MENSAGEM, normalizarPlaca } from "@/lib/domain/placa";
import { normalizarWhatsapp, WHATSAPP_MENSAGEM } from "@/lib/domain/telefone";
import { CAPACIDADE_M3_MAX, CAPACIDADE_T_MAX } from "./status";

const capacidade = (rotulo: string, max: number, unidade: string) =>
  z.preprocess(
    (v) => (typeof v === "string" ? parseNumeroPtBr(v) : v),
    z
      .number({ required_error: `${rotulo} é obrigatória`, invalid_type_error: `${rotulo} é obrigatória` })
      .positive(`${rotulo} deve ser maior que 0`)
      .max(max, `${rotulo} máxima: ${max} ${unidade}`)
  );

/** Motorista (DECISÃO-79): nome + WhatsApp E.164; mesma regra de `fn_gravar_motorista` (0138). */
const MOTORISTA_CAMPOS = {
  motorista_nome: z.string().trim().min(2, "Informe o nome do motorista").max(120, "Nome muito longo"),
  motorista_whatsapp: z
    .string()
    .transform((v) => normalizarWhatsapp(v) ?? "")
    .refine((v) => v !== "", WHATSAPP_MENSAGEM),
};

export const MOTORISTA_SCHEMA = z.object(MOTORISTA_CAMPOS);
export type MotoristaValues = z.infer<typeof MOTORISTA_SCHEMA>;

export const CAMINHAO_FORM_SCHEMA = z.object({
  empreiteira_id: z.string().trim().uuid("Selecione a empreiteira"),
  placa: z.string().transform(normalizarPlaca).refine((p) => PLACA_REGEX.test(p), PLACA_MENSAGEM),
  capacidade_t: capacidade("Capacidade em toneladas", CAPACIDADE_T_MAX, "t"),
  capacidade_m3: capacidade("Capacidade em m³", CAPACIDADE_M3_MAX, "m³"),
  observacao: optionalString(500),
  ...MOTORISTA_CAMPOS,
});

export type CaminhaoFormValues = z.infer<typeof CAMINHAO_FORM_SCHEMA>;

/** Motorista atual; nulo quando não há ou quando a RLS esconde (leitor, apontador). */
export interface MotoristaAtual {
  nome: string;
  whatsapp: string;
}

/** Linha da listagem de `/caminhoes`. */
export interface CaminhaoListRow {
  id: string;
  placa: string;
  capacidade_t: number;
  capacidade_m3: number;
  ativo: boolean;
  empreiteira_id: string;
  empreiteira_nome: string;
  /** Ângulos que já têm foto. */
  angulos: string[];
  motorista: MotoristaAtual | null;
}
