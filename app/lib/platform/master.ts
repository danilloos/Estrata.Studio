"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { requireUser } from "@/lib/auth";
import { NEGADO, type AdminActionState } from "@/lib/admin/_shared";

/**
 * T-209 (D4/D5) — conceder e revogar o perfil Master Admin.
 *
 * A autorização inteira mora no SQL (`platform_admin_conceder`/`_revogar`,
 * mig 0107): exigem `is_platform_admin()`, o alvo precisa ser usuário ativo do
 * cliente de origem de quem concede, e ninguém revoga o próprio perfil. Por
 * isso estas actions usam o client com RLS, nunca o admin client — a conexão do
 * dono do banco ignoraria `auth.uid()` e deixaria a RPC sem saber quem pede.
 */

const USER_ID = z.string().guid();
const GENERICO = "Falha ao gravar. Atualize a página e tente novamente.";

async function chamar(
  rpc: "platform_admin_conceder" | "platform_admin_revogar",
  userId: string,
  mensagemRegra: string
): Promise<AdminActionState> {
  await requireUser();
  const parsed = USER_ID.safeParse(userId);
  if (!parsed.success) return { ok: false, error: "ID de usuário inválido." };

  const supabase = await createServerClient();
  const { error } = await supabase.rpc(rpc, { p_user: parsed.data });
  if (error) {
    if (error.code === "42501") return NEGADO;
    if (error.code === "P0001") return { ok: false, error: mensagemRegra };
    logger.error({ err: error }, `[platform] ${rpc}`);
    return { ok: false, error: GENERICO };
  }

  revalidatePath("/admin/master-admins");
  return { ok: true };
}

export async function concederMasterAction(userId: string): Promise<AdminActionState> {
  return chamar(
    "platform_admin_conceder",
    userId,
    "Só usuários ativos do cliente de origem podem ser Master Admin."
  );
}

export async function revogarMasterAction(userId: string): Promise<AdminActionState> {
  return chamar(
    "platform_admin_revogar",
    userId,
    "Você não pode revogar o seu próprio perfil."
  );
}
