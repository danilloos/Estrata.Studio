"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { podeGerirNc, requireActiveObra, requireUser } from "@/lib/auth";
import { getLoteById } from "@/lib/lote/detalhe/queries";
import { calcularMediasLote } from "@/lib/lote/detalhe/media";
import { abrirNcMediaLote } from "@/lib/tarefa/nc/queries";
import { isParametroNcMediaLote } from "@/lib/tarefa/nc/status";

/**
 * Abre a NC da média reprovada do lote (T-227 S4.4, DECISÃO-65). Mesma função
 * de permissão do botão (`podeGerirNc`: gestor da obra ou admin). O servidor
 * recalcula a média — o navegador só diz o lote e o parâmetro.
 */
export type AbrirNcMediaLoteState =
  | { ok: true; id: string; jaExistia: boolean }
  | { ok: false; error: string };

export async function abrirNcMediaLoteAction(loteId: string, parametro: string): Promise<AbrirNcMediaLoteState> {
  const user = await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeGerirNc(obraId))) {
    return { ok: false, error: "Só o gestor da obra ou o administrador abrem NC pela média do lote." };
  }
  if (!z.string().guid().safeParse(loteId).success || !isParametroNcMediaLote(parametro)) {
    return { ok: false, error: "Lote ou parâmetro inválido." };
  }
  const lote = await getLoteById(loteId, obraId);
  if (!lote) return { ok: false, error: "Lote não encontrado nesta obra." };

  const { medias, leituraFalhou } = await calcularMediasLote(obraId, loteId);
  if (leituraFalhou) return { ok: false, error: "Não foi possível ler as fichas do lote; tente de novo." };
  const media = medias[parametro];
  if (media.status !== "reprovado") {
    return { ok: false, error: "A média deste parâmetro não está reprovada." };
  }

  const r = await abrirNcMediaLote({
    obraId,
    criadoPor: user.id,
    loteId,
    ticket: lote.ticket,
    parametro,
    detalhe: media.detalhe,
  });
  if (r.ok) {
    revalidatePath("/nc");
    revalidatePath(`/lotes/${loteId}`);
  }
  return r;
}
