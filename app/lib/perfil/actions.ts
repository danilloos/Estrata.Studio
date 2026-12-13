"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { PERFIL_FORM_SCHEMA } from "./schema";

import { erroDeCampo } from "@/lib/form/field-errors";
export interface PerfilActionState {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}


/**
 * Salva dados pessoais do próprio usuário (nome, cargo, setor).
 * Grant column-level (migration 0040) já restringe o que este UPDATE pode
 * tocar — is_tenant_admin/tenant_id são inalcançáveis mesmo que alguém
 * adultere o payload (defesa em profundidade, não confia só no zod).
 */
export async function salvarPerfilAction(input: unknown): Promise<PerfilActionState> {
  const parsed = PERFIL_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<PerfilActionState>(parsed.error);

  const user = await requireUser();
  const supabase = await createServerClient();

  const { error } = await supabase
    .from("app_user")
    .update({
      nome: parsed.data.nome,
      cargo: parsed.data.cargo,
      setor: parsed.data.setor,
    })
    .eq("id", user.id);

  if (error) {
    logger.warn({ err: error }, "[perfil.salvarPerfilAction]");
    return { ok: false, error: "Falha ao salvar. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/perfil");
  return { ok: true };
}
