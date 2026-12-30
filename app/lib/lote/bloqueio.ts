import "server-only";

import { resolveUserContext } from "@/lib/auth";
import type { GateEfetivo } from "@/lib/gate/schema";
import type { createServerClient } from "@/lib/supabase-server";

export const BLOQUEIO_SO_GESTOR =
  "Bloquear lote exige papel de gestor da obra ou admin (configurado pelo cliente).";

/** Regra única de "quem pode bloquear o lote", usada pelo botão e pela fila sem internet. `obraId` é a obra do lote. */
export async function podeBloquearLote(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  userId: string,
  obraId: string,
  gate: Pick<GateEfetivo, "exigeGestor">
): Promise<boolean> {
  if (!gate.exigeGestor) return true;
  const ctx = await resolveUserContext(supabase, userId, obraId);
  return ctx.is_tenant_admin || ctx.is_gestor_obra;
}
