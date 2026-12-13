"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { criarFichaDoLote } from "@/lib/lote/saida/queries";

/**
 * Botões "+ Ficha FE20/FE22" do detalhe do lote (T-227 S4.8, DECISÃO-66).
 * Mesma permissão do cadastro de ficha (`podeEscrever`); o lote tem de ser da
 * obra ativa (conferido em `criarFichaDoLote`).
 */
export type CriarFichaDoLoteState = { ok: true; fichaId: string } | { ok: false; error: string };

export async function criarFichaDoLoteAction(loteId: string, feCode: string): Promise<CriarFichaDoLoteState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  if (!z.string().guid().safeParse(loteId).success) return { ok: false, error: "Lote inválido." };
  const r = await criarFichaDoLote(loteId, obraId, feCode);
  if (r.ok) {
    revalidatePath("/fichas");
    revalidatePath(`/lotes/${loteId}`);
  }
  return r;
}
