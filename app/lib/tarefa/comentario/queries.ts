import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { semAcento } from "@/lib/domain/format";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import type { MembroObraOption } from "../schema";
import { notificarMencaoTarefa } from "@/lib/notifications/templates";
import { translatePgError, type TarefaWriteResult } from "../_shared";
import { listMembrosObra } from "../queries";

/**
 * Comentários (chat) com @menção → e-mail (rework 0043). Extraído do núcleo na
 * fatia 2 do T-53.
 *
 * `normalizarMencao` e `extrairMencoes` são puras e exportadas — os testes de
 * menção (`__tests__/mencoes.test.ts`) batem nelas sem mockar o banco.
 */

// ----------------------------------------------------------------------------
// Rework 0043 — Comentários (chat) com @menção → e-mail
// ----------------------------------------------------------------------------

/** Normaliza p/ casar menção: sem acentos, sem espaços, minúsculo. */
export function normalizarMencao(v: string): string {
  return semAcento(v).replace(/\s+/g, "");
}

/**
 * Resolve as menções de um comentário contra os membros da obra.
 * O autocomplete do MentionTextarea insere `@Nome Completo`; o casamento é
 * por contenção do nome normalizado após o '@' (nomes compostos ok, acento
 * e caixa não importam). O autor nunca se auto-notifica.
 */
export function extrairMencoes(args: {
  conteudo: string;
  membros: MembroObraOption[];
  autorId: string;
}): MembroObraOption[] {
  const alvo = normalizarMencao(args.conteudo);
  const mencionados: MembroObraOption[] = [];
  for (const m of args.membros) {
    if (!m.nome || m.user_id === args.autorId) continue;
    const nomeNorm = normalizarMencao(m.nome);
    if (nomeNorm.length >= 2 && alvo.includes("@" + nomeNorm)) {
      mencionados.push(m);
    }
  }
  return mencionados;
}

export async function createComentario(args: {
  tarefaId: string;
  conteudo: string;
}): Promise<TarefaWriteResult> {
  const user = await requireUser();
  const supabase = await createServerClient();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { ok: false, error: "Sessão não confirmada. Atualize a página." };

  // Obra/título da tarefa p/ resolver membros (universo de menção) e e-mail.
  const { data: tarefa } = await supabase
    .from("tarefa")
    .select("obra_id, titulo")
    .eq("id", args.tarefaId)
    .is("excluido_em", null)
    .maybeSingle();
  if (!tarefa) return { ok: false, error: "Tarefa não encontrada ou sem permissão." };

  const { data, error } = await supabase
    .from("tarefa_comentario")
    .insert({
      tenant_id: tenantId,
      tarefa_id: args.tarefaId,
      autor: user.id,
      conteudo: args.conteudo,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: translatePgError(error) };
  const comentarioId = data.id as string;

  // Menções → e-mail (falha de e-mail NÃO bloqueia o comentário).
  try {
    const membros = await listMembrosObra(tarefa.obra_id as string);
    const autorNome =
      membros.find((m) => m.user_id === user.id)?.nome ?? "Um usuário";
    const mencionados = extrairMencoes({
      conteudo: args.conteudo,
      membros,
      autorId: user.id,
    });
    for (const m of mencionados) {
      if (!m.email) continue;
      await notificarMencaoTarefa({
        email: m.email,
        nomeMencionado: m.nome || m.email,
        autorNome,
        tarefaTitulo: (tarefa.titulo as string) ?? "Tarefa",
        tarefaId: args.tarefaId,
        comentario: args.conteudo,
      });
    }
  } catch (err) {
    logger.warn({ err }, "[tarefa.createComentario.emails]");
  }

  return { ok: true, id: comentarioId };
}
