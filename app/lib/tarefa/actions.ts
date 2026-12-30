"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { podeEscrever, requireUser, SO_CONSULTA } from "@/lib/auth";
import { createComentario } from "@/lib/tarefa/comentario/queries";
import { anexarArquivoTarefa, excluirAnexoTarefa } from "@/lib/tarefa/anexo/queries";
import { detectarMimeArquivo } from "@/lib/anexo/tipo";
import type { TarefaActionState } from "@/lib/tarefa/schema";

/** Comentário e anexo servem ao quadro de tarefas e ao de NC (uma NC é uma tarefa). */
function revalidar(): void {
  revalidatePath("/minhas-tarefas");
  revalidatePath("/nc");
}

export async function comentarTarefaAction(
  tarefaId: string,
  conteudo: string
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const c = conteudo.trim();
  if (c.length < 1 || c.length > 2000) {
    return { ok: false, error: "Comentário: 1 a 2000 caracteres." };
  }
  const result = await createComentario({ tarefaId, conteudo: c });
  if (result.ok) revalidar();
  return result;
}

// ----------------------------------------------------------------------------
// T-172 f2 — anexos do card
// ----------------------------------------------------------------------------

const ANEXO_MAX_BYTES = 10 * 1024 * 1024; // = file_size_limit do bucket (mig 0088)
const UUID = z.string().guid();

export async function anexarArquivoTarefaAction(
  formData: FormData
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const tarefaId = String(formData.get("tarefa_id") ?? "");
  const file = formData.get("arquivo");
  if (!UUID.safeParse(tarefaId).success) {
    return { ok: false, error: "Tarefa não identificada." };
  }
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Escolha um arquivo." };
  }
  if (file.size > ANEXO_MAX_BYTES) {
    return { ok: false, error: "Arquivo acima de 10 MB." };
  }
  const cabecalho = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const mime = detectarMimeArquivo(cabecalho, file.name);
  if (!mime) {
    return {
      ok: false,
      error: "Tipo de arquivo não aceito. Envie PDF, imagem (PNG, JPEG, WEBP), DOCX ou XLSX.",
    };
  }
  const r = await anexarArquivoTarefa({ tarefaId, file, mime });
  if (!r.ok) return r;
  revalidar();
  return { ok: true, id: tarefaId };
}

export async function excluirAnexoTarefaAction(
  anexoId: string
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  if (!UUID.safeParse(anexoId).success) {
    return { ok: false, error: "Anexo não identificado." };
  }
  const r = await excluirAnexoTarefa(anexoId);
  if (!r.ok) return r;
  revalidar();
  return { ok: true, id: anexoId };
}
