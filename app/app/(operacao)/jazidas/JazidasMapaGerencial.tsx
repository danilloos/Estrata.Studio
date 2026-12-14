"use client";

import { useEffect, useMemo, useRef } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { maptilerStyleUrl } from "@/lib/maptiler";
import { CONCLUSAO_VIABILIDADE_LABEL } from "@/lib/domain/jazida_catalogo";
import type { JazidaDashboardRow } from "@/lib/jazida_ciclo/schema";
import type { FiltroConclusao } from "@/lib/jazida_ciclo/dashboard";

/**
 * JazidasMapaGerencial (T-124) — mapa do dashboard com 1 marker por jazida,
 * colorido pela conclusão de viabilidade ativa.
 *
 * Deliberadamente NÃO reusa `JazidaMapPanel.tsx` (mesma pasta): aquele mapa
 * mostra os PONTOS DE COLETA de UMA jazida no detalhe; este mostra VÁRIAS
 * jazidas no dashboard, cor por conclusão em vez de horizonte aproveitável —
 * domínio de dados e granularidade diferentes, "estender" ali forçaria uma
 * prop de modo em vez de dois componentes pequenos e claros.
 */
const COR_CONCLUSAO: Readonly<Record<FiltroConclusao, string>> = Object.freeze({
  viavel: CHART_COLORS.okDot,
  viavel_com_restricoes: CHART_COLORS.warnDot,
  inviavel: CHART_COLORS.blockDot,
  inconclusiva: CHART_COLORS.mist,
  sem_analise: "#c4c4c4",
});

export function jazidasComGeo(rows: readonly JazidaDashboardRow[]): JazidaDashboardRow[] {
  return rows.filter(
    (r) =>
      typeof r.latitude === "number" &&
      typeof r.longitude === "number" &&
      Number.isFinite(r.latitude) &&
      Number.isFinite(r.longitude)
  );
}

/** Conteúdo do popup como DOM — código e nome são texto do usuário (T-177: nada de `setHTML`). */
export function popupJazida(j: JazidaDashboardRow): HTMLElement {
  const el = document.createElement("div");
  const codigo = document.createElement("strong");
  codigo.textContent = j.codigo;
  el.append(
    codigo,
    document.createElement("br"),
    j.nome_curto ?? "",
    document.createElement("br"),
    CONCLUSAO_VIABILIDADE_LABEL[j.conclusao_viabilidade ?? "inconclusiva"] ?? "Sem análise"
  );
  return el;
}

export interface JazidasMapaGerencialProps {
  jazidas: JazidaDashboardRow[];
  height?: number;
}

export function JazidasMapaGerencial({ jazidas, height = 420 }: JazidasMapaGerencialProps) {
  const STYLE_URL = useMemo(() => maptilerStyleUrl("streets-v2"), []);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  const comGeo = jazidasComGeo(jazidas);

  useEffect(() => {
    if (!containerRef.current || !STYLE_URL || mapRef.current) return;

    const primeiro = comGeo[0];
    const center: [number, number] = primeiro
      ? [primeiro.longitude as number, primeiro.latitude as number]
      : [-46.6, -23.5];

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center,
      zoom: primeiro ? 8 : 4,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [STYLE_URL]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = comGeo.map((j) => {
      const cor = COR_CONCLUSAO[j.conclusao_viabilidade ?? "sem_analise"];
      const el = document.createElement("div");
      el.style.width = "16px";
      el.style.height = "16px";
      el.style.borderRadius = "50%";
      el.style.background = cor;
      el.style.border = "2px solid white";
      el.style.boxShadow = "0 1px 3px rgba(0,0,0,0.3)";

      const popup = new maplibregl.Popup({ offset: 12 }).setDOMContent(popupJazida(j));

      return new maplibregl.Marker({ element: el })
        .setLngLat([j.longitude as number, j.latitude as number])
        .setPopup(popup)
        .addTo(map);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jazidas]);

  if (!STYLE_URL) {
    return (
      <div
        className="flex items-center justify-center bg-parchment border border-data rounded-card text-app-body text-lichen"
        style={{ height }}
        data-testid="jazidas-mapa-fallback"
      >
        Mapa indisponível — configure NEXT_PUBLIC_MAPTILER_KEY.
      </div>
    );
  }

  return (
    <div className="relative" style={{ height }} data-testid="jazidas-mapa-wrap">
      {/* position inline, não via classe: o CSS do maplibregl carrega depois
          do Tailwind e colapsaria o container (T-152). */}
      <div
        ref={containerRef}
        className="rounded-card border border-data overflow-hidden"
        style={{ position: "absolute", inset: 0 }}
        data-testid="jazidas-mapa"
      />
      <div className="absolute bottom-2 left-2 z-10 bg-paper/95 backdrop-blur-sm rounded-input border border-data px-2.5 py-2 flex flex-col gap-1">
        {(Object.keys(COR_CONCLUSAO) as FiltroConclusao[]).map((k) => (
          <div key={k} className="flex items-center gap-1.5 text-app-label text-lichen">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ background: COR_CONCLUSAO[k] }}
            />
            {k === "sem_analise" ? "Sem análise" : CONCLUSAO_VIABILIDADE_LABEL[k]}
          </div>
        ))}
      </div>
    </div>
  );
}
