"use client";

import { useEffect, useMemo, useRef } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { comGeo, type MapaUsinaEstoque } from "@/lib/mapas/schema";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { formatDecimal } from "@/lib/domain/format";
import { ROTULO_LIGANTE_USINA } from "@/lib/ligante_conta/status";
import { maptilerStyleUrl } from "@/lib/maptiler";

/**
 * UsinaMapPanel (T-98 item 3) — mapa das usinas de asfalto da obra com
 * tooltip da situação do ligante e do saldo de RAP. Espelha PilhaMapPanel: markers
 * DOM 14px, fallback quando NEXT_PUBLIC_MAPTILER_KEY ausente (WebGL não
 * roda em JSDOM — smoke tests só do fallback). Sem clique/seleção:
 * o drill-down /usinas/[id] chega no item 4.
 */

// Mesma cor da camada "Conta de ligante" do MapasConsolidado (F6).
const MARKER_COLOR = CHART_COLORS.chartTeal;

export interface UsinaMapPanelProps {
  usinas: MapaUsinaEstoque[];
  /** Altura do container. Default 420px. */
  height?: number;
}

export function UsinaMapPanel({ usinas, height = 420 }: UsinaMapPanelProps) {
  // T-149: resolvido na chamada — window.__MAPTILER_KEY__ (prod) ou process.env (dev/test/SSR).
  const STYLE_URL = useMemo(() => maptilerStyleUrl("streets-v2"), []);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());

  useEffect(() => {
    if (!containerRef.current || !STYLE_URL || mapRef.current) return;

    const comGeoLista = comGeo(usinas);
    const center: [number, number] =
      comGeoLista.length > 0
        ? [comGeoLista[0].longitude, comGeoLista[0].latitude]
        : [-46.6, -23.5];

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center,
      zoom: 9,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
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

    const comGeoLista = comGeo(usinas);

    const idsAtivos = new Set(comGeoLista.map((u) => u.usinaId));
    for (const [id, marker] of markersRef.current.entries()) {
      if (!idsAtivos.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    }

    comGeoLista.forEach((u) => {
      if (markersRef.current.has(u.usinaId)) return;

      const el = document.createElement("div");
      el.style.width = "14px";
      el.style.height = "14px";
      el.style.borderRadius = "50%";
      el.style.backgroundColor = MARKER_COLOR;
      el.style.border = "2px solid white";
      el.style.boxShadow = "0 1px 4px rgba(0,0,0,0.4)";
      el.title = `${u.nome}. Ligante: ${ROTULO_LIGANTE_USINA[u.ligante]}. RAP: ${formatDecimal(u.saldoRapM3, 1)} m³`;
      el.dataset.usinaId = u.usinaId;

      markersRef.current.set(
        u.usinaId,
        new maplibregl.Marker({ element: el }).setLngLat([u.longitude, u.latitude]).addTo(map)
      );
    });
  }, [usinas]);

  if (!STYLE_URL) {
    const comGeoCount = comGeo(usinas).length;
    return (
      <div
        className="flex flex-col items-center justify-center bg-parchment border border-data rounded-card px-4 text-center"
        style={{ height }}
        data-testid="usina-map-fallback"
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
        <p className="text-app-label text-lichen mt-2">
          {comGeoCount} de {usinas.length} usinas com coordenada
        </p>
      </div>
    );
  }

  return (
    <div className="relative" style={{ height }} data-testid="usina-map-wrap">
      {/* position inline, não via classe: o CSS do maplibregl carrega depois
          do Tailwind e colapsaria o container (PR #44/#45, mesma causa). */}
      <div
        ref={containerRef}
        className="rounded-card border border-data overflow-hidden"
        style={{ position: "absolute", inset: 0 }}
        data-testid="usina-map"
      />
    </div>
  );
}
