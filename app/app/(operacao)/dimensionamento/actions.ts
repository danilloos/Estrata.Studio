"use server";

/**
 * Server Actions — Dimensionamento de Pavimento (T-68).
 *
 * Espelha `ensaios_campo/actions.ts`: FormData → parse compartilhado → zod
 * → monta payload de trecho (via TRECHO_BASE_FIELDS) → queries.ts injeta
 * tenant_id/obra_id/criado_por.
 */

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import {
  PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA,
  buildTrechoInsert,
  buildCamadasInsert,
} from "@/lib/pavimento/schema";
import { parsePavimentoDimensionamentoRaw } from "@/lib/pavimento/parse";
import { createDimensionamento, updateDimensionamento } from "@/lib/pavimento/queries";

import { fieldErrorsFrom } from "@/lib/form/field-errors";
export type PavimentoDimensionamentoActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;


export async function createDimensionamentoAction(
  _prev: PavimentoDimensionamentoActionState,
  formData: FormData
): Promise<PavimentoDimensionamentoActionState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const raw = parsePavimentoDimensionamentoRaw(formData);
  const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos destacados.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const trechoPayload = buildTrechoInsert(parsed.data, obraId);
  const camadas = buildCamadasInsert(parsed.data);

  const result = await createDimensionamento(obraId, trechoPayload, parsed.data, camadas);
  if (!result.id) {
    return { ok: false, error: result.error ?? "Falha ao salvar dimensionamento." };
  }

  revalidatePath("/dimensionamento");
  return { ok: true, id: result.id };
}

export async function updateDimensionamentoAction(
  _prev: PavimentoDimensionamentoActionState,
  formData: FormData
): Promise<PavimentoDimensionamentoActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const id = String(formData.get("id") ?? "").trim();
  const trechoId = String(formData.get("trecho_id") ?? "").trim();
  if (!id || !trechoId) {
    return { ok: false, error: "Dimensionamento inválido." };
  }

  await requireUser();
  const obraId = await requireActiveObra();

  const raw = parsePavimentoDimensionamentoRaw(formData);
  const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos destacados.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const trechoPayload = buildTrechoInsert(parsed.data, obraId);
  const camadas = buildCamadasInsert(parsed.data);

  const result = await updateDimensionamento(id, obraId, trechoId, trechoPayload, parsed.data, camadas);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  revalidatePath("/dimensionamento");
  revalidatePath(`/dimensionamento/${id}`);
  return { ok: true, id };
}
