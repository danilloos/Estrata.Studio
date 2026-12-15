/**
 * Contexto (usuário + cliente + obra) em que o rascunho é guardado agora. Quem informa é o layout da
 * operação, via `ConnectivityPortal` (o cookie da obra é httpOnly). Estado de módulo: uma aba = um contexto.
 * `null` = desconhecido: o rascunho fica desligado.
 */
import type { ContextoRascunho } from "./armazenamento";

let atual: ContextoRascunho | null = null;

export function definirContextoRascunho(ctx: ContextoRascunho | null): void {
  atual = ctx;
}

export function contextoRascunho(): ContextoRascunho | null {
  return atual;
}
