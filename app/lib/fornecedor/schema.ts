/**
 * Schema Zod do Fornecedor (T-BrasilAPI).
 *
 * O fornecedor é tenant-scoped (multi-tenant). `tenant_id` NÃO vem do form —
 * injetado pela server action a partir do JWT (mesmo padrão NF-e/Lote).
 *
 * CNPJ é opcional no DB mas, quando preenchido, deve ter 14 dígitos após
 * strip de pontuação. O lookup BrasilAPI enriquece os campos de cadastro
 * (razao_social, nome_fantasia, situacao_cadastral, endereço).
 */

import { z } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";

/**
 * Valida CNPJ: aceita com ou sem formatação, exige 14 dígitos após strip.
 * Vazio/null é permitido (campo opcional no DB).
 */
export const cnpjField = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .transform((v) => {
    if (!v) return null;
    const limpo = v.replace(/\D/g, "");
    return limpo.length === 14 ? limpo : limpo.length === 0 ? null : v;
  })
  .refine(
    (v) => v === null || /^\d{14}$/.test(v),
    "CNPJ deve ter 14 dígitos (ex.: 12.345.678/0001-90)"
  );

export const FORNECEDOR_FORM_SCHEMA = z.object({
  nome: z
    .string()
    .trim()
    .min(1, "Nome é obrigatório")
    .max(200, "Máximo 200 caracteres"),
  cnpj: cnpjField,
  razao_social: optionalString(200),
  nome_fantasia: optionalString(200),
  situacao_cadastral: optionalString(50),
  cnae_descricao: optionalString(300),
  municipio: optionalString(100),
  uf: optionalString(2),
  cep: optionalString(9),
  ativo: z.boolean().default(true),
  // 0275: só o administrador do cliente manda a marca; para os demais a action nem a inclui (o banco força false).
  homologado_ligante: z.boolean().optional(),
});

export type FornecedorFormValues = z.infer<typeof FORNECEDOR_FORM_SCHEMA>;

/**
 * Row para listagem (campos mínimos para a DataTable).
 */
export interface FornecedorListRow {
  id: string;
  nome: string;
  cnpj: string | null;
  razao_social: string | null;
  situacao_cadastral: string | null;
  municipio: string | null;
  uf: string | null;
  ativo: boolean;
  homologado_ligante: boolean;
}
