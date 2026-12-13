import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { attachFoto, excluirAnexo, listFotosPorEntidade } from "@/lib/anexo/queries";
import { resolveUserContext } from "@/lib/auth";
import type { TarefaAnexoRow } from "../schema";

/** Anexos do card (T-172 f2). Bucket próprio, com escopo de tenant (mig 0088). */
export const BUCKET_TAREFA_ANEXOS = "tarefa-anexos";

async function obraDaTarefa(tarefaId: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tarefa")
    .select("obra_id")
    .eq("id", tarefaId)
    .is("excluido_em", null)
    .maybeSingle();
  if (error) logger.warn({ err: error }, "[tarefa.anexo.obraDaTarefa]");
  return (data?.obra_id as string | undefined) ?? null;
}

export async function listAnexosTarefa(
  tarefaId: string,
  obraId: string
): Promise<TarefaAnexoRow[]> {
  const user = await requireUser();
  const supabase = await createServerClient();
  const [anexos, papel] = await Promise.all([
    listFotosPorEntidade("tarefa", tarefaId, BUCKET_TAREFA_ANEXOS),
    resolveUserContext(supabase, user.id, obraId),
  ]);
  const gestao = papel.is_tenant_admin || papel.is_gestor_obra;
  return anexos.map((a) => ({
    id: a.id,
    nome_arquivo: a.nome_arquivo,
    mime: a.mime,
    tamanho_bytes: a.tamanho_bytes,
    criado_em: a.criado_em,
    url: a.url,
    pode_excluir: gestao || a.criado_por === user.id,
  }));
}

export async function anexarArquivoTarefa(args: {
  tarefaId: string;
  file: File;
  mime: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const obraId = await obraDaTarefa(args.tarefaId);
  if (!obraId) return { ok: false, error: "Tarefa não encontrada ou sem permissão." };
  const r = await attachFoto({
    entidadeTipo: "tarefa",
    entidadeId: args.tarefaId,
    obraId,
    file: args.file,
    bucket: BUCKET_TAREFA_ANEXOS,
    mime: args.mime,
    translateUploadError: () => "Falha no upload do arquivo.",
  });
  return r.error ? { ok: false, error: r.error } : { ok: true };
}

export async function excluirAnexoTarefa(anexoId: string) {
  return excluirAnexo({ anexoId, bucket: BUCKET_TAREFA_ANEXOS });
}
