"use client";

import { useEffect, useMemo, useRef } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import type { PilhaSummary } from "@/lib/pilha/schema";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { maptilerStyleUrl } from "@/lib/maptiler";

/**
 * PilhaMapPanel (T-19)
 *
 * Painel com mapa MapLibre mostrando markers de pilhas de RAP georreferenciadas.
 *
 * Fontes:
 *   - Basemap: MapTiler vector tiles (requer NEXT_PUBLIC_MAPTILER_KEY).
 *   - Style URL: https://api.maptiler.com/maps/streets-v2/style.json?key=KEY
 *
 * Markers:
 *   - Ciano ok (CHART_COLORS.okDot) para status="disponivel"
 *   - Âmbar (CHART_COLORS.warnDot) para status="atencao"
 *   - onClick chama onSelect(id)
 *
 * Sync selectedId → map: quando o usuário seleciona um card na lista,
 * o mapa faz flyTo na localização da pilha (lat/lng precisam estar
 * presentes; sem coords, o marker não existe).
 *
 * Fallback quando NEXT_PUBLIC_MAPTILER_KEY ausente: overlay com instruções
 * para o usuário obter a chave gratuita em maptiler.com — evita tela
 * branca e mantém o painel usável para testes sem rede.
 *
 * Observações sobre testes: WebGL não roda em JSDOM. Testes deste
 * componente são smoke-only (vi.mock("maplibre-gl")). Helpers puros
 * como `statusToColor` e `pilhasComGeo` são exportados e testados
 * isoladamente.
 */

// T-89: dot de status Lattice — não mais o verde/âmbar do tema antigo.
const COLORS: Record<string, string> = {
  disponivel: CHART_COLORS.okDot,
  atencao: CHART_COLORS.warnDot,
};

/** Helpers exportados para testes isolados (sem DOM). */

export function statusToColor(status: PilhaSummary["status"]): string {
  return COLORS[status] ?? COLORS.disponivel;
}

export function pilhasComGeo(pilhas: PilhaSummary[]): PilhaSummary[] {
  return pilhas.filter(
    (p) =>
      typeof p.latitude === "number" &&
      typeof p.longitude === "number" &&
      Number.isFinite(p.latitude) &&
      Number.isFinite(p.longitude)
  );
}

export interface PilhaMapPanelProps {
  pilhas: PilhaSummary[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Altura do container. Default 460px. */
  height?: number;
}

export function PilhaMapPanel({
  pilhas,
  selectedId,
  onSelect,
  height = 460,
}: PilhaMapPanelProps) {
  // T-149: resolvido na chamada — window.__MAPTILER_KEY__ (prod) ou process.env (dev/test/SSR).
  const STYLE_URL = useMemo(() => maptilerStyleUrl("streets-v2"), []);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());

  // Init map (once)
  useEffect(() => {
    if (!containerRef.current) return;
    if (!STYLE_URL) return; // fallback UI é renderizada fora do useEffect
    if (mapRef.current) return; // já inicializado

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center: [-46.6, -23.5], // SP default
      zoom: 8,
    });
    mapRef.current = map;

    return () => {
      // cleanupMarkers
      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Sync markers with pilhas
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const comGeo = pilhasComGeo(pilhas);

    // Remove markers que não estão mais na lista
    const idsAtivos = new Set(comGeo.map((p) => p.id));
    for (const [id, marker] of markersRef.current.entries()) {
      if (!idsAtivos.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    }

    // Adiciona ou atualiza markers
    comGeo.forEach((p) => {
      const existing = markersRef.current.get(p.id);
      if (existing) return; // já existe, não recriia

      const el = document.createElement("div");
      el.style.width = "14px";
      el.style.height = "14px";
      el.style.borderRadius = "50%";
      el.style.backgroundColor = statusToColor(p.status);
      el.style.border = "2px solid white";
      el.style.boxShadow = "0 1px 4px rgba(0,0,0,0.4)";
      el.style.cursor = "pointer";
      el.dataset.pilhaId = p.id;
      el.dataset.pilhaStatus = p.status;

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([p.longitude as number, p.latitude as number])
        .addTo(map);

      el.addEventListener("click", () => {
        onSelect?.(p.id);
      });

      markersRef.current.set(p.id, marker);
    });
  }, [pilhas, onSelect]);

  // flyTo quando selectedId muda
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId) return;
    const target = pilhas.find((p) => p.id === selectedId);
    if (
      !target ||
      typeof target.latitude !== "number" ||
      typeof target.longitude !== "number"
    )
      return;
    map.flyTo({
      center: [target.longitude, target.latitude],
      zoom: 14,
      duration: 800,
    });
  }, [selectedId, pilhas]);

  // Sem key → fallback com instruções
  if (!STYLE_URL) {
    return (
      <div
        className="flex flex-col items-center justify-center bg-parchment border border-subtle rounded-md px-4 text-center"
        style={{ height }}
        data-testid="pilha-map-fallback"
      >
        <div className="text-app-body font-bold text-forest-ink mb-1">
          Mapa indisponível
        </div>
        <p className="text-app-label text-lichen max-w-xs">
          Defina <code className="font-mono">NEXT_PUBLIC_MAPTILER_KEY</code> no{" "}
          <code className="font-mono">.env.local</code> para habilitar o mapa.
          Chave gratuita em{" "}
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
    <div className="relative" style={{ height }} data-testid="pilha-map-wrap">
      <div
        ref={containerRef}
        className="rounded-md border border-subtle overflow-hidden"
        style={{ position: "absolute", inset: 0 }}
        data-testid="pilha-map"
      />

      {/* Legenda sobreposta */}
      <div className="absolute top-2 left-2 bg-paper/95 backdrop-blur-sm rounded-md border border-subtle elev-lattice px-2.5 py-2 z-10">
        <div className="text-label-sm uppercase tracking-[0.06em] font-semibold text-lichen mb-1.5">
          Legenda
        </div>
        <div className="flex flex-col gap-1">
          <LegendItem color={COLORS.disponivel} label="Disponível" />
          <LegendItem color={COLORS.atencao} label="Atenção" />
        </div>
      </div>
    </div>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span
        className="inline-block w-2.5 h-2.5 rounded-full border border-white shadow-xs"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      <span className="text-app-label text-forest-ink">{label}</span>
    </div>
  );
}
