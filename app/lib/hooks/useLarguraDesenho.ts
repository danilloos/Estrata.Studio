"use client";

import { useEffect, useRef, useState } from "react";

/** Largura do contêiner de um desenho em SVG: 1 unidade do desenho = 1 px, então o texto de 12 px é de 12 px de verdade. */
export function useLarguraDesenho(inicial: number, minima: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(inicial);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((entradas) => {
      const w = entradas[0]?.contentRect.width;
      if (w && w > 0) setLargura(Math.max(minima, Math.round(w)));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [minima]);
  return { ref, largura };
}
