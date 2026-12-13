/**
 * Schema Zod da Empreiteira (T-BrasilAPI).
 * Tenant-scoped. Tem campos de contato extras (contato_nome/email/tel).
 */

import { z } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";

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
    "CNPJ deve ter 14 dígitos"
  );

export const EMPREITEIRA_FORM_SCHEMA = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório").max(200),
  cnpj: cnpjField,
  razao_social: optionalString(200),
  nome_fantasia: optionalString(200),
  situacao_cadastral: optionalString(50),
  cnae_descricao: optionalString(300),
  municipio: optionalString(100),
  uf: optionalString(2),
  cep: optionalString(9),
  contato_nome: optionalString(200),
  contato_email: z.string().trim().email("E-mail inválido").max(200).optional().or(z.literal("").transform(() => null as unknown as string)),
  contato_tel: optionalString(30),
});

export type EmpreiteiraFormValues = z.infer<typeof EMPREITEIRA_FORM_SCHEMA>;

export interface EmpreiteiraListRow {
  id: string;
  nome: string;
  cnpj: string | null;
  razao_social: string | null;
  situacao_cadastral: string | null;
  municipio: string | null;
  uf: string | null;
  contato_nome: string | null;
  contato_tel: string | null;
}

/**
 * Lista de opção para `<select>` de empreiteira (T-53 fatia 4). Mesma história
 * do `UsinaOption`: morava em `lib/trecho/schema.ts`. Par:
 * `listEmpreiteirasForProducaoSelect` em `./queries.ts`.
 */
export interface EmpreiteiraOption {
  id: string;
  nome: string;
}
