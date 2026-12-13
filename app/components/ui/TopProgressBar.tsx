"use client";

import { useEffect, useState } from "react";
import { useRouteProgress } from "@/lib/hooks/useRouteProgress";

/**
 * Barra de progresso no topo (§6.3 do DS Brief) — acento do tenant, um dos
 * 4 usos permitidos pra cor do tenant fora de nav/foco/link (D19). Cresce
 * de forma indeterminada enquanto a navegação está em curso, salta pra
 * 100% e desvanece quando o `RouteProgressSignal` do destino desmonta
 * (conteúdo real montado).
 */
export function TopProgressBar() {
  const loading = useRouteProgress();
  const [visible, setVisible] = useState(false);
  const [pct, setPct] = useState(0);

  useEffect(() => {
    if (loading) {
      setVisible(true);
      const raf = requestAnimationFrame(() => setPct(78));
      return () => cancelAnimationFrame(raf);
    }
    setPct((prev) => (prev > 0 ? 100 : prev));
    const timeout = setTimeout(() => {
      setVisible(false);
      setPct(0);
    }, 260);
    return () => clearTimeout(timeout);
  }, [loading]);

  return (
    <div
      aria-hidden
      data-testid="top-progress-bar"
      data-active={loading ? "true" : "false"}
      className="fixed top-0 left-0 h-[3px] bg-accent-500 z-[200] ease-out"
      style={{
        width: `${pct}%`,
        opacity: visible ? 1 : 0,
        transitionProperty: "width, opacity",
        transitionDuration: loading ? "1100ms" : "220ms",
      }}
    />
  );
}
