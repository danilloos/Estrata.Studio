"use client";

import { useEffect, useMemo, useRef } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { maptilerStyleUrl } from "@/lib/maptiler";
import type { PontoColetaRow } from "@/lib/jazida/schema";

/**
 * JazidaMapPanel (Fase 5) — mapa dos pontos de coleta da jazida.
 *
 * Mirror de PilhaMapPanel (T-19): markers DOM por ponto, flyTo ao selecionar,
 * fallback quando NEXT_PUBLIC_MAPTILER_KEY ausente. Basemap MapTiler streets
 * (dados OpenStreetMap) — mesma infra do painel de pilhas de RAP.
 *
 * Marcadores coloridos por horizonte aproveitável (verde quando o ponto tem
 * camada aproveitável, cinza quando não) — regra visual análoga ao dashboard
 * de viabilidade da BD GPV §14.4, sem duplicar a análise do Estrata.
 */

const COR_APROVEITAVEL = CHART_COLORS.okDot;
const COR_SEM = "#9ca3af"; // gray-400

/** Helpers exportados para testes isolados (sem DOM/WebGL). */

export function pontoTemHorizonteAproveitavel(p: PontoColetaRow): boolean {
  return p.camadas.some((c) => c.horizonte_aproveitavel);
}

export function pontosComGeo(pontos: PontoColetaRow[]): PontoColetaRow[] {
  return pontos.filter(
    (p) =>
      typeof p.latitude === "number" &&
      typeof p.longitude === "number" &&
      Number.isFinite(p.latitude) &&
      Number.isFinite(p.longitude)
  );
}

export interface JazidaMapPanelProps {
  pontos: PontoColetaRow[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Coordenada da jazida (fallback de centro quando há). */
  jazidaLatitude?: number | null;
  jazidaLongitude?: number | null;
  height?: number;
}

export function JazidaMapPanel({
  pontos,
  selectedId,
  onSelect,
  jazidaLatitude,
  jazidaLongitude,
  height = 420,
}: JazidaMapPanelProps) {
  // T-149: resolvido na chamada — window.__MAPTILER_KEY__ (prod) ou process.env (dev/test/SSR).
  const STYLE_URL = useMemo(() => maptilerStyleUrl("streets-v2"), []);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());

  useEffect(() => {
    if (!containerRef.current) return;
    if (!STYLE_URL) return;
    if (mapRef.current) return;

    const center: [number, number] =
      typeof jazidaLongitude === "number" && typeof jazidaLatitude === "number"
        ? [jazidaLongitude, jazidaLatitude]
        : [-46.6, -23.5];

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center,
      zoom: 14,
    });
    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const comGeo = pontosComGeo(pontos);

    const idsAtivos = new Set(comGeo.map((p) => p.id));
    for (const [id, marker] of markersRef.current.entries()) {
      if (!idsAtivos.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    }

    comGeo.forEach((p) => {
      if (markersRef.current.has(p.id)) return;

      const el = document.createElement("div");
      el.style.width = "14px";
      el.style.height = "14px";
      el.style.borderRadius = "50%";
      el.style.backgroundColor = pontoTemHorizonteAproveitavel(p)
        ? COR_APROVEITAVEL
        : COR_SEM;
      el.style.border = "2px solid white";
      el.style.boxShadow = "0 1px 4px rgba(0,0,0,0.4)";
      el.style.cursor = "pointer";
      el.dataset.pontoId = p.id;
      el.title = p.codigo;

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([p.longitude, p.latitude])
        .addTo(map);

      el.addEventListener("click", () => {
        onSelect?.(p.id);
      });

      markersRef.current.set(p.id, marker);
    });
  }, [pontos, onSelect]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId) return;
    const target = pontos.find((p) => p.id === selectedId);
    if (!target) return;
    map.flyTo({
      center: [target.longitude, target.latitude],
      zoom: 16,
      duration: 800,
    });
  }, [selectedId, pontos]);

  if (!STYLE_URL) {
    return (
      <div
        className="flex flex-col items-center justify-center bg-parchment border border-data rounded-card px-4 text-center"
        style={{ height }}
        data-testid="jazida-map-fallback"
      >
        <div className="text-app-body font-bold text-forest-ink mb-1">Mapa indisponível</div>
        <p className="text-app-label text-lichen max-w-xs">
          Defina <code className="font-mono">NEXT_PUBLIC_MAPTILER_KEY</code> no{" "}
          <code className="font-mono">.env.local</code> para habilitar o mapa. Chave gratuita em{" "}
          <a
            href="https://cloud.maptiler.com/account/keys/"
            target="_blank"
            rel="noreferrer"
            className="text-forest-ink underline"
          >
            maptiler.com
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="relative" style={{ height }} data-testid="jazida-map-wrap">
      <div
        ref={containerRef}
        className="rounded-card border border-data overflow-hidden"
        style={{ position: "absolute", inset: 0 }}
        data-testid="jazida-map"
      />
      <div className="absolute top-2 left-2 bg-paper/95 backdrop-blur-sm rounded-card border border-data px-2.5 py-2 z-10">
        <div className="text-app-label font-medium text-lichen mb-1.5">
          Legenda
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full border border-white shadow-xs"
              style={{ backgroundColor: COR_APROVEITAVEL }}
              aria-hidden="true"
            />
            <span className="text-app-label text-forest-ink">Horizonte aproveitável</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full border border-white shadow-xs"
              style={{ backgroundColor: COR_SEM }}
              aria-hidden="true"
            />
            <span className="text-app-label text-forest-ink">Sem horizonte aproveitável</span>
          </div>
        </div>
      </div>
    </div>
  );
}
