import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AplicacaoMapPanel } from "../AplicacaoMapPanel";

/**
 * AplicacaoMapPanel (T-28) — smoke tests.
 *
 * Foco: integração do wrap com MapLibreHeatmapLayer. WebGL não roda em
 * JSDOM — mock completo. Helper `computeWeightDomain` é testado no
 * próprio componente do MapLibreHeatmapLayer.
 */

// --- Mock maplibre-gl ----------------------------------------------------

vi.mock("maplibre-gl", () => ({
  default: {
    Map: vi.fn(() => ({
      addSource: vi.fn(),
      addLayer: vi.fn(),
      getSource: vi.fn(),
      on: vi.fn(),
      remove: vi.fn(),
    })),
  },
}));

// --- Tests ---------------------------------------------------------------

const emptyGeoJson: GeoJSON.FeatureCollection<GeoJSON.Point> = {
  type: "FeatureCollection",
  features: [],
};

const oneFeature: GeoJSON.FeatureCollection<GeoJSON.Point> = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-46.6, -23.5] },
      properties: { espessura_mm: 50 },
    },
  ],
};

describe("AplicacaoMapPanel", () => {
  it("renderiza header com título 'Mapa de calor — espessura'", () => {
    render(<AplicacaoMapPanel geojson={emptyGeoJson} />);
    expect(
      screen.getByText("Mapa de calor — espessura")
    ).toBeInTheDocument();
  });

  it("exibe contagem de pontos (singular)", () => {
    render(<AplicacaoMapPanel geojson={oneFeature} />);
    expect(screen.getByText(/1 ponto/)).toBeInTheDocument();
  });

  it("exibe contagem de pontos (plural)", () => {
    const manyFeatures: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [-46.6, -23.5] },
          properties: { espessura_mm: 50 },
        },
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [-46.7, -23.6] },
          properties: { espessura_mm: 75 },
        },
      ],
    };
    render(<AplicacaoMapPanel geojson={manyFeatures} />);
    expect(screen.getByText(/2 pontos/)).toBeInTheDocument();
  });

  it("mostra overlay de empty state quando features.length === 0", () => {
    render(<AplicacaoMapPanel geojson={emptyGeoJson} />);
    expect(screen.getByTestId("aplicacao-map-empty")).toBeInTheDocument();
    expect(
      screen.getByText(/Sem aplicações no filtro atual/)
    ).toBeInTheDocument();
  });

  it("não mostra overlay de empty state quando há features", () => {
    render(<AplicacaoMapPanel geojson={oneFeature} />);
    expect(screen.queryByTestId("aplicacao-map-empty")).not.toBeInTheDocument();
  });

  it("renderiza wrap com testid heatmap-map-fallback (sem NEXT_PUBLIC_MAPTILER_KEY)", () => {
    // Sem key, MapLibreHeatmapLayer renderiza fallback — verificamos que
    // o painel não quebra mesmo nesse cenário.
    render(<AplicacaoMapPanel geojson={emptyGeoJson} />);
    expect(screen.getByTestId("aplicacao-map-panel")).toBeInTheDocument();
  });
});
