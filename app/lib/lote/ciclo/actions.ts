"use server";

import { revalidatePath } from "next/cache";
import { requireUser, podeAbrirLote, podeReabrirLote } from "@/lib/auth";
import { ABRIR_LOTE_SCHEMA, REABRIR_LOTE_SCHEMA } from "./schema";
import { abrirLote, fecharLote, reabrirLote } from "./queries";

/**
 * Actions do ciclo do lote da usina (T-250 fatia 3). Em `lib/` porque a fatia 4
 * (saída) reaproveita (SEC-5 item 2). Botão e action usam `podeAbrirLote` /
 * `podeReabrirLote` por usina (SEC-5 item 4); o banco repete a regra.
 */

const SEM_PERMISSAO_ABRIR = "Só o administrador do cliente, o gestor ou o fiscal da usina pode abrir e fechar lote.";
const SEM_PERMISSAO_REABRIR = "Só o administrador do cliente ou o gestor pode reabrir lote.";

export type AbrirLoteState = { ok: true; id: string; codigo: string } | { ok: false; error: string };
export type CicloLoteState = { ok: true } | { ok: false; error: string };

function atualizarTelas(usinaId: string): void {
  revalidatePath(`/usinas/${usinaId}`);
  revalidatePath("/lotes");
}

export async function abrirLoteAction(input: {
  usina_id: string;
  dosagem_id: string;
  data?: string;
}): Promise<AbrirLoteState> {
  await requireUser();
  if (!(await podeAbrirLote(input.usina_id))) return { ok: false, error: SEM_PERMISSAO_ABRIR };

  const parsed = ABRIR_LOTE_SCHEMA.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  const r = await abrirLote(parsed.data);
  if (r.error || !r.id || !r.codigo) return { ok: false, error: r.error ?? "Falha ao abrir o lote." };

  atualizarTelas(parsed.data.usina_id);
  return { ok: true, id: r.id, codigo: r.codigo };
}

export async function fecharLoteAction(usinaId: string, loteId: string): Promise<CicloLoteState> {
  await requireUser();
  if (!(await podeAbrirLote(usinaId))) return { ok: false, error: SEM_PERMISSAO_ABRIR };

  const parsed = REABRIR_LOTE_SCHEMA.shape.lote_id.safeParse(loteId);
  if (!parsed.success) return { ok: false, error: "Lote inválido." };

  const r = await fecharLote(parsed.data);
  if (!r.ok) return r;
  atualizarTelas(usinaId);
  return { ok: true };
}

export async function reabrirLoteAction(usinaId: string, loteId: string, justificativa: string): Promise<CicloLoteState> {
  await requireUser();
  if (!(await podeReabrirLote(usinaId))) return { ok: false, error: SEM_PERMISSAO_REABRIR };

  const parsed = REABRIR_LOTE_SCHEMA.safeParse({ lote_id: loteId, justificativa });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  const r = await reabrirLote(parsed.data.lote_id, parsed.data.justificativa);
  if (!r.ok) return r;
  atualizarTelas(usinaId);
  return { ok: true };
}
