"use server";

/**
 * Server Actions — Transferência de RAP (T-98, cluster Usina/RAP/Dosagem).
 *
 * Espelha `fresagem/actions.ts`: FormData → parse compartilhado → zod →
 * queries.ts injeta tenant_id/obra_id/criado_por + geo-auditoria.
 */

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { TRANSFERENCIA_RAP_FORM_SCHEMA, buildTransferenciaRapInsert } from "@/lib/transferencia_rap/schema";
import { parseGeoCapturaFromForm } from "@/lib/form/parse-form-value";
import { parseTransferenciaRapRaw } from "@/lib/transferencia_rap/parse";
import { createTransferenciaRap } from "@/lib/transferencia_rap/queries";

import { fieldErrorsFrom } from "@/lib/form/field-errors";
export type TransferenciaRapActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;


export async function criarTransferenciaRapAction(
  _prev: TransferenciaRapActionState,
  formData: FormData
): Promise<TransferenciaRapActionState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const raw = parseTransferenciaRapRaw(formData);
  const parsed = TRANSFERENCIA_RAP_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos destacados.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const payload = buildTransferenciaRapInsert(parsed.data, obraId);
  const geo = parseGeoCapturaFromForm(formData);

  const result = await createTransferenciaRap(payload, geo);
  if (!result.id) {
    return { ok: false, error: result.error ?? "Falha ao salvar transferência." };
  }

  revalidatePath("/rap/transferencias");
  return { ok: true, id: result.id };
}
