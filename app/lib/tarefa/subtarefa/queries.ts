import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { translatePgError, type TarefaWriteResult } from "../_shared";

/** Sub-tarefas (rework 0043). Extraído do núcleo na fatia 2 do T-53. */

// ----------------------------------------------------------------------------
// Rework 0043 — Sub-tarefas
// ----------------------------------------------------------------------------

export async function createSubtarefa(args: {
  tarefaId: string;
  titulo: string;
}): Promise<TarefaWriteResult> {
  const user = await requireUser();
  const supabase = await createServerClient();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { ok: false, error: "Sessão não confirmada. Atualize a página." };

  // Próxima ordem = max(ordem)+1 dentro da tarefa (ordem é única por tarefa).
  const { data: ultima } = await supabase
    .from("tarefa_subtarefa")
    .select("ordem")
    .eq("tarefa_id", args.tarefaId)
    .is("excluido_em", null)
    .order("ordem", { ascending: false })
    .limit(1)
    .maybeSingle();
  const ordem = ((ultima?.ordem as number | undefined) ?? 0) + 1;

  const { data, error } = await supabase
    .from("tarefa_subtarefa")
    .insert({
      tenant_id: tenantId,
      tarefa_id: args.tarefaId,
      ordem,
      titulo: args.titulo,
      criado_por: user.id,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: translatePgError(error) };
  return { ok: true, id: data.id as string };
}

export async function toggleSubtarefa(args: {
  subtarefaId: string;
  concluida: boolean;
}): Promise<TarefaWriteResult> {
  const user = await requireUser();
  const supabase = await createServerClient();
  const patch = args.concluida
    ? { concluida: true, concluida_por: user.id, concluida_em: new Date().toISOString() }
    : { concluida: false, concluida_por: null, concluida_em: null };
  const { error } = await supabase
    .from("tarefa_subtarefa")
    .update(patch)
    .eq("id", args.subtarefaId);
  if (error) return { ok: false, error: translatePgError(error) };
  return { ok: true, id: args.subtarefaId };
}

export async function excluirSubtarefa(subtarefaId: string): Promise<TarefaWriteResult> {
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("tarefa_subtarefa")
    .update({ excluido_em: new Date().toISOString() })
    .eq("id", subtarefaId);
  if (error) return { ok: false, error: translatePgError(error) };
  return { ok: true, id: subtarefaId };
}

