"use client";

import { useSyncExternalStore } from "react";

/**
 * Sinal de progresso de navegação (motion — §6.3 do DS Brief).
 *
 * Pub-sub mínimo, sem dependência nova: `RouteProgressSignal` (montado
 * dentro do fallback Suspense de cada `loading.tsx`) chama `start`/`finish`
 * pelo ciclo de vida do componente; `TopProgressBar` e a logo animada da
 * Sidebar (`BrandLockup animated`) só leem via `useRouteProgress`.
 *
 * Simplificado (2026-08-25, feedback do usuário): a 1ª versão tinha um
 * `variant "full"` que cobria a tela inteira em troca de módulo — corrigido
 * pra "discreto, sem fechar a visão da tela, em TODA transição que demora"
 * (não só troca de módulo). Um sinal `loading` só, sem variante — a logo
 * que já fica sempre visível na Sidebar anima em qualquer navegação.
 */

let loading = false;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function routeProgressStart(): void {
  loading = true;
  emit();
}

export function routeProgressFinish(): void {
  loading = false;
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  return loading;
}

function getServerSnapshot(): boolean {
  return false;
}

export function useRouteProgress(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
