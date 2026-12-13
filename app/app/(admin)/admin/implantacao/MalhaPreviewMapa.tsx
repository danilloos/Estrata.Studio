"use client";

import { useEffect, useRef } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { maptilerStyleUrl } from "@/lib/maptiler";
import { COR_LACUNA, COR_UNICA, paletaDosLotes } from "./cores";

export interface PontoMalha {
  lon: number;
  lat: number;
  /**
   * Etapa Lotes (f5): código do lote dono do marco; `null` = marco sem lote
   * (lacuna, em vermelho). Ausente = prévia simples da f3, cor única.
   */
  grupo?: string | null;
}

/** Expressão de cor do MapLibre: por lote quando há grupos, senão cor única. */
function corDosPontos(pontos: PontoMalha[]): maplibregl.ExpressionSpecification | string {
  if (!pontos.some((p) => p.grupo !== undefined)) return COR_UNICA;
  const paleta = paletaDosLotes(pontos.map((p) => p.grupo).filter((g): g is string => !!g));
  if (Object.keys(paleta).length === 0) return COR_LACUNA;
  return ["match", ["get", "grupo"], ...Object.entries(paleta).flat(), COR_LACUNA] as unknown as maplibregl.ExpressionSpecification;
}

/**
 * Prévia da malha lida do KMZ (T-169 f3) — 1 source GeoJSON + 1 layer
 * `circle` na GPU (mesma técnica do MapaCamadas: milhares de marcos não viram
 * milhares de nós DOM). Só exibe; clique e edição não fazem parte da prévia.
 */
export function MalhaPreviewMapa({ pontos, height = 360 }: { pontos: PontoMalha[]; height?: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Resolvida na chamada (T-149): window.__MAPTILER_KEY__ em prod.
  const estilo = maptilerStyleUrl("streets-v2");

  useEffect(() => {
    if (!containerRef.current || !estilo || pontos.length === 0) return;

    const limites = pontos.reduce(
      (b, p) => b.extend([p.lon, p.lat]),
      new maplibregl.LngLatBounds([pontos[0].lon, pontos[0].lat], [pontos[0].lon, pontos[0].lat])
    );
    const mapa = new maplibregl.Map({
      container: containerRef.current,
      style: estilo,
      bounds: limites,
      fitBoundsOptions: { padding: 32 },
    });

    mapa.on("load", () => {
      mapa.addSource("malha-previa", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: pontos.map((p) => ({
            type: "Feature",
            properties: { grupo: p.grupo ?? "" },
            geometry: { type: "Point", coordinates: [p.lon, p.lat] },
          })),
        },
      });
      mapa.addLayer({
        id: "malha-previa",
        type: "circle",
        source: "malha-previa",
        paint: { "circle-radius": 2.5, "circle-color": corDosPontos(pontos), "circle-opacity": 0.85 },
      });
    });

    return () => mapa.remove();
  }, [pontos, estilo]);

  if (!estilo) {
    return (
      <p className="text-app-label text-mist" data-testid="malha-previa-mapa">
        Mapa indisponível neste ambiente (chave do MapTiler ausente) — a prévia segue pelo relatório.
      </p>
    );
  }

  // `region`, não `img`: o MapLibre injeta botões de controle e um canvas
  // focável aqui dentro, e `img` não admite filho interativo (axe
  // `nested-interactive`).
  return (
    <div
      ref={containerRef}
      style={{ height }}
      className="w-full rounded-card overflow-hidden"
      data-testid="malha-previa-mapa"
      role="region"
      aria-label={`Prévia no mapa de ${pontos.length} marcos`}
    />
  );
}
