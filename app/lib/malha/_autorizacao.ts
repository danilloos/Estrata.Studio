import "server-only";
import { z } from "@/lib/zod";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Autorização das escritas na malha (T-169) — compartilhada pela importação
 * do KMZ (f3) e pela reimportação da planilha (f4).
 *
 * Mesmo invariante de lib/admin/_shared.ts: contexto resolvido com RLS, alvo
 * conferido pelo client RLS E contra o tenant efetivo, e só depois disso o
 * chamador escreve com service_role.
 */

export type FalhaMalha = { ok: false; status: 400 | 401 | 403 | 409 | 500; erro: string };

export const falhaMalha = (status: FalhaMalha["status"], erro: string): FalhaMalha => ({
  ok: false,
  status,
  erro,
});

export async function autorizarConcessao(
  projetoId: string
): Promise<{ ok: true; tenantId: string } | FalhaMalha> {
  const ctx = await autorizar();
  if (!ctx) return falhaMalha(401, "Não autenticado.");
  if (!podeAdministrar(ctx)) return falhaMalha(403, "Só o administrador do cliente altera a malha.");
  if (!z.string().guid().safeParse(projetoId).success) return falhaMalha(400, "Concessão inválida.");

  const supabase = await createServerClient();
  const { data: projeto } = await supabase
    .from("projeto")
    .select("id, tenant_id")
    .eq("id", projetoId)
    .maybeSingle();
  if (!projeto || projeto.tenant_id !== ctx.tenantId) {
    return falhaMalha(403, "Concessão fora do seu cliente.");
  }
  return { ok: true, tenantId: projeto.tenant_id as string };
}
