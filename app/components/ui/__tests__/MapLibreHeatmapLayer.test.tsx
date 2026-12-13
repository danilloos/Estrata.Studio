import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  MapLibreHeatmapLayer,
  computeWeightDomain,
  FOREST_INTENSITY_RAMP,
} from "../MapLibreHeatmapLayer";

/**
 * MapLibreHeatmapLayer (T-28) — smoke tests.
 *
 * WebGL não roda em JSDOM — mock completo. Foco em:
 *   - Fallback sem NEXT_PUBLIC_MAPTILER_KEY (overlay com instruções)
 *   - Helper `computeWeightDomain` (puro, sem DOM)
 *   - Helper `FOREST_INTENSITY_RAMP` (constante exportada)
 */

// --- Mock maplibre-gl -----------------------------------------------------

const mockMapInstance = {
  addSource: vi.fn(),
  addLayer: vi.fn(),
  getSource: vi.fn(),
  on: vi.fn(),
  remove: vi.fn(),
};

vi.mock("maplibre-gl", () => ({
  default: {
    Map: vi.fn(() => mockMapInstance),
  },
}));

// --- Helper tests ---------------------------------------------------------

describe("computeWeightDomain", () => {
  it("retorna [min, max] de weightProperty", () => {
    const data: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { espessura_mm: 50 },
        },
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { espessura_mm: 100 },
        },
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { espessura_mm: 75 },
        },
      ],
    };
    expect(computeWeightDomain(data, "espessura_mm")).toEqual([50, 100]);
  });

  it("retorna [0, 1] para FeatureCollection vazia", () => {
    const data: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: "FeatureCollection",
      features: [],
    };
    expect(computeWeightDomain(data, "espessura_mm")).toEqual([0, 1]);
  });

  it("retorna [min, min+1] quando todos valores são iguais (evita div/0)", () => {
    const data: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { espessura_mm: 50 },
        },
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { espessura_mm: 50 },
        },
      ],
    };
    expect(computeWeightDomain(data, "espessura_mm")).toEqual([50, 51]);
  });

  it("ignora valores não-numéricos", () => {
    const data: GeoJSON.FeatureCollection<GeoJSON.Point> = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { espessura_mm: "abc" },
        },
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { espessura_mm: 80 },
        },
      ],
    };
    expect(computeWeightDomain(data, "espessura_mm")).toEqual([80, 80 + 1]);
  });
});

describe("FOREST_INTENSITY_RAMP", () => {
  it("tem 5 stops (incluindo o stop 0 transparente)", () => {
    expect(FOREST_INTENSITY_RAMP).toHaveLength(5);
    // Stop 0 deve ter alpha 0 (transparente) para evitar cor sólida em áreas sem dados.
    expect(FOREST_INTENSITY_RAMP[0][0]).toBe(0);
    expect(FOREST_INTENSITY_RAMP[0][1]).toMatch(/rgba\([^)]+,\s*0\)/);
  });

  // O último stop é chart.forest (#2a4e1c), não o verde de marca de cliente (#045820).
  it("último stop é 1 com a cor mais escura (chart.forest)", () => {
    expect(FOREST_INTENSITY_RAMP[FOREST_INTENSITY_RAMP.length - 1][0]).toBe(1);
    expect(FOREST_INTENSITY_RAMP[FOREST_INTENSITY_RAMP.length - 1][1]).toBe("#2a4e1c");
  });
});

// --- Component smoke tests ----------------------------------------------

describe("MapLibreHeatmapLayer — fallback sem NEXT_PUBLIC_MAPTILER_KEY", () => {
  it("renderiza overlay com instruções quando key ausente", () => {
    render(
      <MapLibreHeatmapLayer
        data={{ type: "FeatureCollection", features: [] }}
        weightProperty="espessura_mm"
      />
    );
    expect(screen.getByTestId("heatmap-map-fallback")).toBeInTheDocument();
    expect(screen.getByText(/NEXT_PUBLIC_MAPTILER_KEY/)).toBeInTheDocument();
  });
});
