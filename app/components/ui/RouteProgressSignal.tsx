"use client";

import { useEffect } from "react";
import { routeProgressFinish, routeProgressStart } from "@/lib/hooks/useRouteProgress";

/**
 * Sinaliza o ciclo de vida de uma navegação em curso — montado dentro do
 * fallback Suspense de cada `loading.tsx` (via `PageLoading`). Enquanto o
 * Server Component da rota resolve, este componente está montado; quando
 * o conteúdo real substitui o fallback, o React desmonta ele e o `finally`
 * do `useEffect` fecha o sinal (`TopProgressBar` + logo animada da Sidebar
 * reagem — nenhuma cobre a tela, ver `useRouteProgress`).
 */
export function RouteProgressSignal() {
  useEffect(() => {
    routeProgressStart();
    return () => routeProgressFinish();
  }, []);
  return null;
}
