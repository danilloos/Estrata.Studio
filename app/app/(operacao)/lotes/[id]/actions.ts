"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import {
  isLoteStatus,
  isTransicaoPermitida,
  exigeJustificativa,
  type LoteStatus,
} from "@/lib/lote/status";
import {
  getLoteById,
  updateLoteStatus,
} from "@/lib/lote/detalhe/queries";
import { getGateEfetivo } from "@/lib/gate/queries";
import { resolveUserContext } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { SYNC_LIMITS } from "@/lib/offline/protocol";

// T-224 F4 (item 14): forma da entrada conferida por zod antes do banco.
const ENTRADA_SCHEMA = z.object({
  loteId: z.string().trim().guid(),
  novoStatus: z.string().trim(),
  justificativa: z.string().trim().max(SYNC_LIMITS.textoLongo),
});

/**
 * Server Action — transição de status do lote (T-16.x / T-O0).
 *
 * Acionada por `<form action={updateLoteStatusAction}>` no detalhe do lote
 * (`LoteStatusActions.tsx`). Um botão por transição permitida — o FormData
 * carrega `loteId` + `novoStatus` (+ `justificativa` quando exigida).
 *
 * Camadas de validação (defesa em profundidade — UI nunca é fonte de verdade):
 *   1. `requireUser` + `requireActiveObra` — contexto server-side
 *   2. `isLoteStatus(novoStatus)` — rejeita strings fora do enum DB
 *   3. Busca o lote por id (RLS filtra por tenant+obra no `getLoteById`)
 *      → 404 traduzido como "não encontrado"
 *   4. `isTransicaoPermitida(atual, novoStatus)` — máquina de estados
 *      (`LOTE_TRANSICOES` em lib/lote/status.ts)
 *   5. `exigeJustificativa(atual, novoStatus)` — `justificativa` obrigatória
 *      não-vazia para bloqueio/liberação; opcional nas demais
 *   6. `updateLoteStatus` — UPDATE no DB (RLS `lote_write` valida novamente)
 *
 * Após sucesso: `revalidatePath("/lotes")` (badge muda na listagem) +
 * `revalidatePath("/lotes/[id]")` (detalhe re-renderiza com novo status).
 *
 * Retorno (useFormState-compatible):
 *   { ok: true } | { ok: false, error?, fieldErrors? } | null
 *
 * Observação: esta action NÃO consulta o motor T-14 — a sugestão do motor é
 * computada no `page.tsx` (server-side, pura) e exibida na UI. A decisão
 * final é do operador (pode bloquear um lote "válido" se houver motivo
 * técnico não coberto pelo motor). O motor apenas **sugere** o próximo status.
 */
export type UpdateLoteStatusState =
  | { ok: true }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function updateLoteStatusAction(
  _prev: UpdateLoteStatusState,
  formData: FormData
): Promise<UpdateLoteStatusState> {
  // 1. Contexto server-side
  const user = await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  // 2. Extrai valores do FormData
  const entrada = ENTRADA_SCHEMA.safeParse({
    loteId: String(formData.get("loteId") ?? ""),
    novoStatus: String(formData.get("novoStatus") ?? ""),
    justificativa: String(formData.get("justificativa") ?? ""),
  });

  // 3. Validações básicas de forma
  if (!entrada.success) {
    const longa = entrada.error.issues.some((i) => i.path[0] === "justificativa");
    return longa
      ? { ok: false, error: "Justificativa muito longa.", fieldErrors: { justificativa: `Máximo ${SYNC_LIMITS.textoLongo} caracteres.` } }
      : { ok: false, error: "ID do lote ausente ou inválido." };
  }
  const { loteId, novoStatus: novoStatusRaw, justificativa: justificativaRaw } = entrada.data;
  if (!isLoteStatus(novoStatusRaw)) {
    return { ok: false, error: "Status inválido." };
  }
  const novoStatus: LoteStatus = novoStatusRaw;

  // 4. Busca lote atual (RLS já filtra por tenant+obra)
  const lote = await getLoteById(loteId, obraId);
  if (!lote) {
    return {
      ok: false,
      error: "Lote não encontrado nesta obra.",
    };
  }
  const statusAtual = lote.status;

  // 5. Máquina de estados — transição permitida?
  if (!isTransicaoPermitida(statusAtual, novoStatus)) {
    return {
      ok: false,
      error: `Transição não permitida: ${statusAtual} → ${novoStatus}.`,
    };
  }

  // 6a. P4 — bloquear_lote é gate configurável (não existia trava de role
  // pra isso antes; tenant pode agora exigir gestor/admin pra bloquear).
  const gateBloquearLote =
    novoStatus === "bloqueado" ? await getGateEfetivo(obraId, "bloquear_lote") : undefined;
  if (gateBloquearLote?.exigeGestor) {
    const supabase = await createServerClient();
    const userCtx = await resolveUserContext(supabase, user.id, obraId);
    if (!userCtx.is_tenant_admin && !userCtx.is_gestor_obra) {
      return {
        ok: false,
        error: "Bloquear lote exige papel de gestor da obra ou admin (configurado pelo cliente).",
      };
    }
  }

  // 6b. Justificativa obrigatória para bloqueio/liberação?
  const needsJustificativa = exigeJustificativa(statusAtual, novoStatus, gateBloquearLote);
  if (needsJustificativa && justificativaRaw.length < 10) {
    return {
      ok: false,
      error: "Justificativa obrigatória para esta transição (mínimo 10 caracteres).",
      fieldErrors: {
        justificativa:
          "Descreva o motivo técnico (mínimo 10 caracteres).",
      },
    };
  }
  const justificativa = needsJustificativa ? justificativaRaw : null;

  // 7. UPDATE no DB (RLS `lote_write` valida novamente no Postgres)
  const result = await updateLoteStatus(
    loteId,
    obraId,
    novoStatus,
    justificativa
  );

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  // 8. Revalidação — lista + detalhe
  revalidatePath("/lotes");
  revalidatePath(`/lotes/${loteId}`);

  return { ok: true };
}
