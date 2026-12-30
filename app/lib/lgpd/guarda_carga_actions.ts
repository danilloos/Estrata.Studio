"use server";

import { revalidatePath } from "next/cache";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { mensagemErroBanco } from "@/lib/db/erro";
import { erroDeCampo } from "@/lib/form/field-errors";
import { createServerClient } from "@/lib/supabase-server";
import { NEGADO, type AdminActionState } from "@/lib/admin/_shared";
import { GuardaCargaSchema } from "./guarda_carga";

const MSG_ERRO = {
  rls: "Sem permissão para esta operação.",
  padrao: "Não foi possível salvar o prazo agora. Tente de novo.",
};

/** Define ou retira (`anos` nulo) o prazo de guarda das cargas. Só o administrador do cliente; o banco confere de novo. */
export async function definirGuardaCargaAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx?.tenantId) return NEGADO;

  const parsed = GuardaCargaSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  const supabase = await createServerClient();
  const { error } = await supabase.rpc("guarda_carga_definir", { p_anos: parsed.data.anos });
  if (error) {
    logger.warn({ err: error }, "[lgpd] definirGuardaCargaAction");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  revalidatePath("/admin/privacidade");
  revalidatePath("/admin");
  return { ok: true };
}
