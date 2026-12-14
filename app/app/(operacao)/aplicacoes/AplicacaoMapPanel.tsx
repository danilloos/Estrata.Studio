"use client";

import { MapLibreHeatmapLayer } from "@/components/ui/MapLibreHeatmapLayer";

/**
 * AplicacaoMapPanel (T-28)
 *
 * Wrap fino sobre `MapLibreHeatmapLayer` que configura o peso do heatmap
 * como `espessura_mm`. Lógica de cores/domínio fica no componente reusável.
 *
 * Em estado vazio (geojson.features.length === 0), mostra overlay com
 * mensagem de empty state.
 */
export interface AplicacaoMapPanelProps {
  geojson: GeoJSON.FeatureCollection<GeoJSON.Point>;
}

export function AplicacaoMapPanel({ geojson }: AplicacaoMapPanelProps) {
  const isEmpty = geojson.features.length === 0;

  return (
    <div
      className="bg-paper border border-subtle rounded-md p-3 space-y-2"
      data-testid="aplicacao-map-panel"
    >
      <div className="flex items-baseline justify-between">
        <h2 className="font-sans font-bold text-forest-ink text-base">
          Mapa de calor — espessura
        </h2>
        <span className="text-app-label text-lichen">
          {geojson.features.length}{" "}
          {geojson.features.length === 1 ? "ponto" : "pontos"}
        </span>
      </div>
      <div className="relative">
        <MapLibreHeatmapLayer
          data={geojson}
          weightProperty="espessura_mm"
          height={420}
        />
        {isEmpty && (
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none z-20"
            data-testid="aplicacao-map-empty"
          >
            <div className="bg-paper/95 backdrop-blur-sm border border-subtle rounded-md px-4 py-3 text-center elev-lattice max-w-sm">
              <p className="text-app-body font-semibold text-forest-ink mb-1">
                Sem aplicações no filtro atual
              </p>
              <p className="text-app-label text-lichen">
                Ajuste os filtros acima ou cadastre uma nova aplicação pelo
                formulário abaixo.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
