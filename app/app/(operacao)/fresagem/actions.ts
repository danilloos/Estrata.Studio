"use server";

/**
 * Server Actions — Fresagem (Fase 2, plano dos 5 módulos).
 *
 * Espelha `dimensionamento/actions.ts`: FormData → parse compartilhado →
 * zod → monta payload de trecho (via TRECHO_BASE_FIELDS/buildTrechoInsert)
 * → queries.ts injeta tenant_id/obra_id/criado_por + geo-auditoria.
 */

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import {
  FRESAGEM_FORM_SCHEMA,
  FRESAGEM_UPDATE_SCHEMA,
  buildTrechoInsert,
  buildFresagemInsert,
} from "@/lib/fresagem/schema";
import { parseFormNumber, parseGeoCapturaFromForm } from "@/lib/form/parse-form-value";
import { parseFresagemRaw } from "@/lib/fresagem/parse";
import { createFresagem, updateFresagem } from "@/lib/fresagem/queries";

import { fieldErrorsFrom } from "@/lib/form/field-errors";
export type FresagemActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;


export async function criarFresagemAction(
  _prev: FresagemActionState,
  formData: FormData
): Promise<FresagemActionState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const raw = parseFresagemRaw(formData);
  const parsed = FRESAGEM_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos destacados.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const trechoPayload = buildTrechoInsert(parsed.data, obraId);
  const fresagemPayload = buildFresagemInsert(parsed.data, "", obraId);
  const geo = parseGeoCapturaFromForm(formData);

  const result = await createFresagem(obraId, trechoPayload, fresagemPayload, geo);
  if (!result.id) {
    return { ok: false, error: result.error ?? "Falha ao salvar fresagem." };
  }

  revalidatePath("/fresagem");
  return { ok: true, id: result.id };
}

export async function atualizarFresagemAction(
  _prev: FresagemActionState,
  formData: FormData
): Promise<FresagemActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { ok: false, error: "Fresagem inválida." };

  await requireUser();
  const obraId = await requireActiveObra();

  const raw = {
    medida: String(formData.get("medida") ?? "").trim(),
    quantidade: parseFormNumber(formData.get("quantidade")),
    largura_m: parseFormNumber(formData.get("largura_m")),
    placa_caminhao: String(formData.get("placa_caminhao") ?? "").trim(),
    observacao: String(formData.get("observacao") ?? "").trim() || undefined,
  };
  const parsed = FRESAGEM_UPDATE_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos destacados.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const geo = parseGeoCapturaFromForm(formData);
  const result = await updateFresagem(id, obraId, parsed.data, geo);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  revalidatePath("/fresagem");
  revalidatePath(`/fresagem/${id}`);
  return { ok: true, id };
}
