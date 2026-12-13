"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import { maptilerStyleUrl } from "@/lib/maptiler";

export type BasemapId = "ruas" | "satelite";

/**
 * Basemap Ruas/Satélite dos mapas MapLibre (T-217 item 12: antes escrito em
 * `HomeMap`, `MapasConsolidado` e `MapaCamadas`).
 *
 * T-149: os estilos são resolvidos na chamada (não no módulo) —
 * `window.__MAPTILER_KEY__` em produção, `process.env` em dev/test/SSR.
 * O caller continua dono da criação do mapa e usa `BASEMAPS[basemap]` como
 * estilo inicial. A troca fica em `useAplicarBasemap`, chamado DEPOIS do
 * efeito que cria o mapa: assim o `setStyle` do mount roda com o mapa já
 * criado, como antes (no `MapaCamadas` ele dispara o `styledata` que
 * re-adiciona as camadas).
 */
export function useBasemap() {
  const BASEMAPS = useMemo(
    () => ({
      ruas: maptilerStyleUrl("streets-v2"),
      satelite: maptilerStyleUrl("hybrid"),
    }),
    [],
  );
  const [basemap, setBasemap] = useState<BasemapId>("ruas");
  return { BASEMAPS, basemap, setBasemap };
}

/** Chama `map.setStyle(url)` quando a URL muda e o mapa existe. */
export function useAplicarBasemap(
  mapRef: RefObject<{ setStyle(url: string): unknown } | null>,
  url: string | null | undefined,
) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !url) return;
    map.setStyle(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
}
