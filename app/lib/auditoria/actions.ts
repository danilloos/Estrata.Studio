"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { requireUser } from "@/lib/auth";
import { ENTIDADES_RESTAURAVEIS, type EntidadeRestauravel } from "@/lib/admin/schema";

export interface RestaurarVersaoState {
  ok: boolean;
  error?: string;
}

/**
 * Restaura um registro para uma versão histórica via RPC `restaurar_versao`
 * (migration 0037). A RPC é SECURITY DEFINER e faz sua PRÓPRIA checagem de
 * autorização (is_tenant_admin() OU gestor da obra) + janela de versões —
 * esta action só traduz erro pt-BR e revalida a rota do caller.
 *
 * `path` é a rota a revalidar após restaurar (o caller sabe onde está).
 */
export async function restaurarVersaoAction(
  entidadeTipo: EntidadeRestauravel,
  entidadeId: string,
  auditoriaId: string,
  path: string,
  geo?: { lat: number | null; lng: number | null }
): Promise<RestaurarVersaoState> {
  await requireUser();
  if (!ENTIDADES_RESTAURAVEIS.includes(entidadeTipo)) {
    return { ok: false, error: "Entidade não suporta restauro." };
  }

  const supabase = await createServerClient();
  const { error } = await supabase.rpc("restaurar_versao", {
    p_entidade_tipo: entidadeTipo,
    p_entidade_id: entidadeId,
    p_auditoria_id: auditoriaId,
    p_capturado_lat: geo?.lat ?? null,
    p_capturado_lng: geo?.lng ?? null,
  });

  if (error) {
    logger.warn({ err: error }, "[auditoria.restaurarVersaoAction]");
    if (/Acesso negado/i.test(error.message)) {
      return { ok: false, error: "Sem permissão para restaurar — só admin do tenant ou gestor da obra." };
    }
    if (/fora da janela/i.test(error.message)) {
      return { ok: false, error: "Esta versão não está mais disponível para restauro." };
    }
    return { ok: false, error: "Falha ao restaurar. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath(path);
  return { ok: true };
}
