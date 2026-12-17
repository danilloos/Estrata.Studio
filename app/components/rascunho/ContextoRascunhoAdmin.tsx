"use client";

import { definirContextoRascunho } from "@/lib/rascunho/contexto";

/** A administração não tem obra ativa: a chave do rascunho usa esta marca no lugar da obra. */
export const OBRA_ADMIN = "admin";

/**
 * Contexto do rascunho nas telas de administração (usuário + cliente). Montado no layout `(admin)`, como o
 * `ConnectivityPortal` faz na operação. Sem cliente (Master Admin que ainda não assumiu um), o rascunho fica desligado.
 */
export function ContextoRascunhoAdmin({ userId, clienteId }: { userId: string; clienteId: string | null }) {
  definirContextoRascunho(clienteId ? { userId, clienteId, obraId: OBRA_ADMIN } : null);
  return null;
}
