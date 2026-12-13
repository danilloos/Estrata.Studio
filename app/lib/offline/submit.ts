/**
 * Helpers de submit offline-first (T-60) — usados pelos Form Panels.
 *
 * Padrão (ADR-002 D2 — fast-path):
 *   1. Online → Server Action normalmente.
 *   2. Offline (navigator.onLine === false) → enfileira direto.
 *   3. Online mas a action falha por REDE (cai no meio) → enfileira.
 *
 * O painel mostra "salvo offline — sincroniza quando a conexão voltar".
 */

import type { OfflineOp } from "./protocol";
import { openOfflineStore } from "./db";
import { enqueueOp } from "./queue";

/** Enfileira uma operação (store abre lazy; falha silenciosa não deve ocorrer). */
export async function enqueueOfflineOp(op: OfflineOp): Promise<boolean> {
  try {
    const store = await openOfflineStore();
    await enqueueOp(store, op);
    return true;
  } catch {
    return false; // IndexedDB indisponível — caller trata como erro normal
  }
}

/**
 * Detecta erro de rede em chamada de Server Action.
 *
 * Offline, o fetch do RSC falha com TypeError ("Failed to fetch") — erros de
 * domínio chegam como objeto {ok:false}, não como throw, então só erros de
 * transporte chegam aqui.
 */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  if (err instanceof Error) {
    return /fetch|network|conex|conect|failed to send|load failed/i.test(
      err.message
    );
  }
  return false;
}

/** navigator.onLine com fallback true (assume online quando indisponível). */
export function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
