/**
 * Lista de CNPJ aceitos como destinatário da nota fiscal de ligante (0275, tabela `tenant_cnpj_aceito`).
 * Matriz e filiais do cliente; o administrador do cliente mantém a lista em "Minha empresa".
 */

import { z } from "@/lib/zod";
import { cnpjField } from "@/lib/fornecedor/schema";

export const CNPJ_ACEITO_SCHEMA = z.object({
  cnpj: cnpjField.refine((v) => v !== null, "Informe o CNPJ com 14 dígitos.").transform((v) => v as string),
  razao_social: z.string().trim().min(1, "Informe a razão social.").max(300, "Máximo 300 caracteres"),
});

export type CnpjAceitoValores = z.infer<typeof CNPJ_ACEITO_SCHEMA>;

export interface CnpjAceitoLinha {
  id: string;
  cnpj: string;
  razao_social: string;
  criado_em: string;
}
