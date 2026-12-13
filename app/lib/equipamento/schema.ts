/**
 * Schema Zod do Equipamento (T-69).
 *
 * Autoridade: supabase/migrations/0026_t69_equipamento_calibracao.sql
 * (tabelas `equipamento` + `equipamento_tipo_ensaio` + `ensaio_equipamento`).
 *
 * `codigo` NÃO vai no form — gerado pelo trigger `fn_equipamento_gera_codigo`
 * no INSERT. `tenant_id`/`criado_por` também não — injetados pela action.
 */

import { z } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";

/**
 * Tipo do equipamento (T-250 4a-b, DECISÃO-80). Nulo = sem tipo (equipamentos antigos).
 * Só `termometro` com calibração vigente registra saída de carga. CHECK `equipamento_tipo_check`
 * (migration 0138) com teste de paridade.
 */
export const EQUIPAMENTO_TIPOS = ["termometro"] as const;
export type EquipamentoTipo = (typeof EQUIPAMENTO_TIPOS)[number];
export const EQUIPAMENTO_TIPO_LABEL: Readonly<Record<EquipamentoTipo, string>> = Object.freeze({
  termometro: "Termômetro",
});

export const EQUIPAMENTO_FORM_SCHEMA = z.object({
  descricao: z.string().trim().min(1, "Descrição é obrigatória").max(200),
  tipo: z
    .union([z.enum(EQUIPAMENTO_TIPOS), z.literal("")])
    .optional()
    .transform((v) => (v ? v : null)),
  marca: optionalString(120),
  numero_certificado: optionalString(120),
  data_calibracao: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida")
    .optional()
    .or(z.literal("").transform(() => null as unknown as string)),
  data_validade: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida")
    .optional()
    .or(z.literal("").transform(() => null as unknown as string)),
  observacao: optionalString(500),
  ativo: z.coerce.boolean().default(true),
  tipos_ensaio: z.array(z.string().trim().min(1)).default([]),
});

export type EquipamentoFormValues = z.infer<typeof EQUIPAMENTO_FORM_SCHEMA>;

export interface EquipamentoListRow {
  id: string;
  codigo: string;
  descricao: string;
  marca: string | null;
  data_validade: string | null;
  ativo: boolean;
}

export interface EquipamentoDetalheRow extends EquipamentoListRow {
  tipo: EquipamentoTipo | null;
  numero_certificado: string | null;
  data_calibracao: string | null;
  observacao: string | null;
  criado_em: string;
  tipos_ensaio: readonly string[];
}
