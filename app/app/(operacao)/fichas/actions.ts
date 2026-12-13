"use server";

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { FICHA_STATUS_UPDATE_SCHEMA } from "@/lib/ficha/schema";
import { isFichaStatus, type FichaStatus } from "@/lib/ficha/status";
import { updateFichaStatus } from "@/lib/ficha/queries";
import { fieldErrorsFirstOf } from "@/lib/form/field-errors";

/**
 * Server Actions — Fichas de Ensaios (T-40.0).
 *
 * Uma action: `updateFichaStatusAction` — state machine (FormData → zod →
 * updateFichaStatus). A criação de ficha mora no assistente
 * (`fichas/nova/actions.ts`); o antigo `createFichaAction` e o formulário
 * `FichaFormPanel` foram removidos.
 *
 * Revalidação: após sucesso, `revalidatePath("/fichas")` refaz a listagem
 * e `revalidatePath("/fichas/[id]")` refaz o detalhe.
 *
 * Retorno (discriminated union):
 *   { ok: true; fichaId } | { ok: false; error?; fieldErrors? } | null
 *
 * `null` = estado inicial (nunca submetido) — nenhum banner nesse caso.
 */

// ----------------------------------------------------------------------------
// updateFichaStatusAction — state machine
// ----------------------------------------------------------------------------

export type UpdateFichaStatusState =
  | { ok: true; fichaId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function updateFichaStatusAction(
  _prev: UpdateFichaStatusState,
  formData: FormData
): Promise<UpdateFichaStatusState> {
  // 1. Contexto server-side.
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  // 2. Extrai FormData.
  const raw = {
    fichaId: String(formData.get("fichaId") ?? "").trim(),
    novoStatus: String(formData.get("novoStatus") ?? "").trim(),
    justificativa: String(formData.get("justificativa") ?? "").trim(),
    parecer: String(formData.get("parecer") ?? "").trim(),
  };

  // 3. zod validação básica de forma.
  const parsed = FICHA_STATUS_UPDATE_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      fieldErrors: fieldErrorsFirstOf(parsed.error.issues),
      error: "Verifique os campos destacados.",
    };
  }

  // 4. Type-narrowing: zod garante `novoStatus: FichaStatus`.
  const novoStatus: FichaStatus = parsed.data.novoStatus;
  void isFichaStatus; // import mantém typeguard disponível p/ refinos futuros

  // 5. Delega para queries.updateFichaStatus (state machine + role + RLS).
  const result = await updateFichaStatus(
    parsed.data.fichaId,
    obraId,
    novoStatus,
    {
      justificativa: parsed.data.justificativa,
      parecer: parsed.data.parecer,
    }
  );

  if (result.error || !result.id) {
    return { ok: false, error: result.error ?? "Falha ao atualizar status." };
  }

  // 6. Revalidação — lista + detalhe.
  revalidatePath("/fichas");
  revalidatePath(`/fichas/${result.id}`);
  // O status muda a elegibilidade da ficha na média do lote.
  if (result.loteId) revalidatePath(`/lotes/${result.loteId}`);
  return { ok: true, fichaId: result.id };
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------


// ----------------------------------------------------------------------------
// devolverFichasEmLoteAction — T-234: reprova em lote as fichas em ensaio
// ----------------------------------------------------------------------------

export type DevolverFichasState =
  | { ok: true; devolvidas: number; falhas: { fichaId: string; error: string }[] }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

const MAX_DEVOLVER_LOTE = 100;
const MIN_MOTIVO = 20;

/**
 * "Devolver em lote" = marcar como reprovadas as fichas selecionadas que ainda
 * estão em ensaio, com um motivo único e obrigatório. Cada ficha passa pela
 * mesma `updateFichaStatus` da ação individual (state machine + papel de
 * validador + RLS + NC automática); falha numa não impede as demais.
 */
export async function devolverFichasEmLoteAction(
  _prev: DevolverFichasState,
  formData: FormData
): Promise<DevolverFichasState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const ids = [
    ...new Set(formData.getAll("fichaIds").map((v) => String(v).trim()).filter(Boolean)),
  ];
  const motivo = String(formData.get("justificativa") ?? "").trim();

  if (ids.length === 0) return { ok: false, error: "Selecione ao menos uma ficha." };
  if (ids.length > MAX_DEVOLVER_LOTE) {
    return { ok: false, error: `Máximo de ${MAX_DEVOLVER_LOTE} fichas por vez.` };
  }
  if (motivo.length < MIN_MOTIVO) {
    return { ok: false, error: `Informe o motivo (mínimo ${MIN_MOTIVO} caracteres).` };
  }

  let devolvidas = 0;
  const falhas: { fichaId: string; error: string }[] = [];
  for (const fichaId of ids) {
    const r = await updateFichaStatus(fichaId, obraId, "reprovado", {
      justificativa: motivo,
      parecer: "reprovado",
      apenasDe: "em_ensaio",
    });
    if (r.error || !r.id) falhas.push({ fichaId, error: r.error ?? "Falha ao reprovar." });
    else {
      devolvidas++;
      if (r.loteId) revalidatePath(`/lotes/${r.loteId}`);
    }
  }

  revalidatePath("/fichas");
  return { ok: true, devolvidas, falhas };
}
