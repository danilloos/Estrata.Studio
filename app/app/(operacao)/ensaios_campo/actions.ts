"use server";

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import {
  ENSAIO_CAMPO_FORM_SCHEMA,
  buildTrechoPayload,
  buildEnsaioCampoInsert,
  buildCorposProvaInsert,
} from "@/lib/ensaio_campo/schema";
import { parseEnsaioCampoRaw } from "@/lib/ensaio_campo/parse";
import { createEnsaioCampo } from "@/lib/ensaio_campo/queries";
import { getLimiteEfetivo } from "@/lib/limite_aceite/queries";
import { fieldErrorsFrom } from "@/lib/form/field-errors";

/**
 * Server Action — criar Ensaio de Campo (T-30).
 *
 * Fluxo:
 *   1. requireUser + requireActiveObra → obraId (cookie `pavicycle_obra_id`)
 *   2. Extrai valores do FormData — cabeçalho (trecho + tipo + data) + array
 *      de corpos de prova (grid editável, índices nomeados `cp[N][campo]`).
 *   3. zod valida (ENSAIO_CAMPO_FORM_SCHEMA) — autoritativo client+server
 *   4. buildTrechoPayload + buildEnsaioCampoInsert + buildCorposProvaInsert
 *      → monta 3 payloads (trecho, ensaio_campo, corpo_prova[])
 *   5. createEnsaioCampo (queries.ts) → 3 inserts sequenciais, injeta
 *      tenant_id (JWT) + criado_por (auth.uid()); RLS valida tenant+obra
 *   6. revalidatePath("/ensaios_campo") — DataTable reflete o insert
 *
 * SEM hook FP (decisão confirmada no planejamento 2026-08-10): ensaio_campo
 * é gate de QA normativo (R3/R4/R5), separado do FP do lote. FP hoje é
 * lote-scoped; a estrutura Fornecedor→Contrato→Obra para FP-por-contrato
 * ainda não existe fisicamente.
 *
 * Retorno (CreateEnsaioCampoState):
 *   { ok: true, ensaioCampoId } | { ok: false, error?, fieldErrors? } | null
 */
export type CreateEnsaioCampoState =
  | { ok: true; ensaioCampoId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function createEnsaioCampoAction(
  _prev: CreateEnsaioCampoState,
  formData: FormData
): Promise<CreateEnsaioCampoState> {
  // 1. Contexto server-side
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  // 2. Extrai valores do FormData (parse compartilhado com /api/sync — T-60)
  const raw = parseEnsaioCampoRaw(formData);

  // 3. Validação zod
  const parsed = ENSAIO_CAMPO_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFrom(parsed.error.issues);
    return {
      ok: false,
      fieldErrors,
      error: "Verifique os campos destacados.",
    };
  }

  // 4. Monta payloads (trecho + ensaio_campo + corpos_prova)
  const trechoPayload = buildTrechoPayload(parsed.data, obraId);
  const ensaioPayload = buildEnsaioCampoInsert(parsed.data, "", obraId);
  // Fase 4 (limites de aceite): meta GC efetiva da config tenant→obra
  // (default normativa quando não configurada — o motor nunca fica sem meta).
  const limiteGc = await getLimiteEfetivo(obraId, "meta_gc");
  const corposPayload = buildCorposProvaInsert(parsed.data, "", limiteGc.min_percent);

  // 5. Insert — createEnsaioCampo injeta tenant_id + criado_por + trecho_id
  const created = await createEnsaioCampo(
    obraId,
    trechoPayload,
    ensaioPayload,
    corposPayload
  );
  if (created.error || !created.id) {
    return {
      ok: false,
      error: created.error ?? "Falha ao salvar ensaio de campo.",
    };
  }

  // 6. Revalidação — listagem de ensaios_campo + detalhe.
  revalidatePath("/ensaios_campo");
  return { ok: true, ensaioCampoId: created.id };
}
