"use client";

import clsx from "clsx";
import { useRouteProgress } from "@/lib/hooks/useRouteProgress";

/**
 * Sinal de troca de tela: zebrado fino no alto, na cor das ações. Corre enquanto a navegação está em curso e só
 * aparece depois de 0,4 s, para a troca rápida não piscar. Some quando o `RouteProgressSignal` do destino desmonta
 * (conteúdo real montado).
 */
export function TopProgressBar() {
  const loading = useRouteProgress();
  return (
    <div
      aria-hidden
      data-testid="top-progress-bar"
      data-active={loading ? "true" : "false"}
      className={clsx(
        "zebrado pointer-events-none fixed inset-x-0 top-0 z-200 bg-accent-50 text-accent-500 transition-opacity [--zebrado-h:6px]",
        loading ? "zebrado-anda opacity-100 delay-[400ms] duration-150" : "opacity-0 duration-[220ms]",
      )}
    />
  );
}
