"use server";

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { PERIODO_MEDICAO_CREATE_SCHEMA } from "@/lib/trecho/periodo/schema";
import { createPeriodoMedicao } from "@/lib/trecho/periodo/queries";
import { fieldErrorsFirstOf } from "@/lib/form/field-errors";

/**
 * Server Action — abrir novo período de medição (T-29.D).
 *
 * Fluxo:
 *   1. requireUser + requireActiveObra → obraId
 *   2. zod valida (PERIODO_MEDICAO_CREATE_SCHEMA)
 *   3. createPeriodoMedicao (queries.ts) — numero sequencial calculado
 *      pela app; RLS decide quem pode inserir (admin/gestor da obra)
 *   4. revalidatePath("/producao") — listagem reflete o novo período
 */
export type CreatePeriodoState =
  | { ok: true; periodoId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> };

export async function criarPeriodoMedicaoAction(
  input: unknown
): Promise<CreatePeriodoState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const parsed = PERIODO_MEDICAO_CREATE_SCHEMA.safeParse(input);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFirstOf(parsed.error.issues);
    return { ok: false, fieldErrors, error: "Verifique os campos destacados." };
  }

  const result = await createPeriodoMedicao(
    obraId,
    parsed.data.empreiteira_id,
    parsed.data.mes_referencia
  );
  if (result.error || !result.id) {
    return { ok: false, error: result.error ?? "Falha ao abrir o período." };
  }

  revalidatePath("/producao");
  return { ok: true, periodoId: result.id };
}
