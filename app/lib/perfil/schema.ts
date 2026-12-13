import { z } from "@/lib/zod";

/**
 * Perfil do usuário — dados pessoais (Task usuário 2026-08-22 #3).
 *
 * Autoridade: supabase/migrations/0040_perfil_dados_pessoais.sql
 * (`app_user.cargo/setor`, grant column-level self-update).
 *
 * `telefone` saiu do perfil (minimização de dados / LGPD — nunca houve SMS/2FA
 * que o usasse); a coluna cai em migration própria. Ver
 * `SPECS-Pavicycle.studio.md §Conta-Cancelamento §7`.
 */

export const PERFIL_FORM_SCHEMA = z.object({
  nome: z.string().trim().min(2, "Nome deve ter ao menos 2 caracteres").max(140, "Nome muito longo"),
  cargo: z
    .string()
    .trim()
    .max(120, "Máximo 120 caracteres")
    .transform((v) => (v === "" ? null : v))
    .optional()
    .nullable(),
  setor: z
    .string()
    .trim()
    .max(120, "Máximo 120 caracteres")
    .transform((v) => (v === "" ? null : v))
    .optional()
    .nullable(),
});

export type PerfilFormValues = z.infer<typeof PERFIL_FORM_SCHEMA>;

export interface PerfilDados {
  nome: string | null;
  email: string | null;
  cargo: string | null;
  setor: string | null;
}
