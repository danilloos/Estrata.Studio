"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { requireUser, podeEscreverSondagem, SO_CONSULTA } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { anexarArquivoSondagem, excluirAnexoSondagem } from "@/lib/sondagem/anexo";
import { TIPOS_ANEXO, TIPOS_FOTO_TESTEMUNHO } from "@/lib/sondagem/schema";

/** Anexos da sondagem (SPECS §Sondagens §3.8). Validação de conteúdo e tamanho em `lib/sondagem/anexo.ts`. */

export interface AnexoActionState {
  ok: boolean;
  id?: string;
  error?: string;
  avisos?: string[];
}

const UUID = z.string().guid();
const TIPO = z.preprocess((v) => (v === null || v === "" ? undefined : v), z.enum(TIPOS_ANEXO).optional());

export async function anexarSondagemAction(sondagemId: string, formData: FormData): Promise<AnexoActionState> {
  await requireUser();
  if (!(await podeEscreverSondagem(sondagemId))) return { ok: false, error: SO_CONSULTA };
  if (!UUID.safeParse(sondagemId).success) return { ok: false, error: "Sondagem não identificada." };
  const tipo = TIPO.safeParse(formData.get("tipo"));
  if (!tipo.success) return { ok: false, error: "Tipo de anexo inválido." };
  const file = formData.get("arquivo");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Escolha um arquivo." };

  const r = await anexarArquivoSondagem({ sondagemId, file, tipo: tipo.data });
  if (!r.ok) return r;
  revalidatePath(`/sondagens/${sondagemId}`);
  return { ok: true, id: r.id };
}

const TIPO_FOTO = z.enum(TIPOS_FOTO_TESTEMUNHO);

/** Foto da pista ou do fechamento do furo do testemunho: só esses dois tipos, só imagem (`anexarArquivoSondagem`). */
export async function anexarFotoTestemunhoAction(sondagemId: string, formData: FormData): Promise<AnexoActionState> {
  await requireUser();
  if (!(await podeEscreverSondagem(sondagemId))) return { ok: false, error: SO_CONSULTA };
  if (!UUID.safeParse(sondagemId).success) return { ok: false, error: "Sondagem não identificada." };
  const tipo = TIPO_FOTO.safeParse(formData.get("tipo"));
  if (!tipo.success) return { ok: false, error: "Tipo de foto inválido." };
  const file = formData.get("arquivo");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Escolha uma foto." };

  const r = await anexarArquivoSondagem({ sondagemId, file, tipo: tipo.data });
  if (!r.ok) return r;
  revalidatePath(`/sondagens/${sondagemId}`);
  return { ok: true, id: r.id };
}

export async function excluirAnexoSondagemAction(anexoId: string, justificativa?: string): Promise<AnexoActionState> {
  await requireUser();
  if (!UUID.safeParse(anexoId).success) return { ok: false, error: "Anexo não identificado." };
  // O anexo vale pela concessão do furo dono (T-281 J2); anexo que a RLS esconde nega.
  const supabase = await createServerClient();
  const { data: dono } = await supabase.from("sondagem_anexo").select("sondagem_id").eq("id", anexoId).maybeSingle();
  const sondagemId = (dono as { sondagem_id?: string } | null)?.sondagem_id;
  if (!sondagemId) return { ok: false, error: "Anexo não encontrado ou sem permissão." };
  if (!(await podeEscreverSondagem(sondagemId))) return { ok: false, error: SO_CONSULTA };
  const r = await excluirAnexoSondagem(anexoId, justificativa);
  if (!r.ok) return r;
  revalidatePath("/sondagens");
  revalidatePath(`/sondagens/${r.sondagemId}`);
  return { ok: true, id: anexoId, avisos: r.avisos };
}
