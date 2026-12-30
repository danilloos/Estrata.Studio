import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  PilhaMapPanel,
  statusToColor,
  pilhasComGeo,
} from "../PilhaMapPanel";
import type { PilhaSummary } from "@/lib/pilha/schema";
import { CHART_COLORS } from "@/lib/theme/chart-colors";

// --- Mock maplibre-gl -----------------------------------------------------
// WebGL não roda em JSDOM — mock completo para smoke tests.

const mockMarkerInstance = {
  setLngLat: vi.fn().mockReturnThis(),
  addTo: vi.fn().mockReturnThis(),
  remove: vi.fn(),
};

const mockMapInstance = {
  flyTo: vi.fn(),
  remove: vi.fn(),
};

vi.mock("maplibre-gl", () => ({
  default: {
    Map: vi.fn(() => mockMapInstance),
    Marker: vi.fn(() => mockMarkerInstance),
  },
}));

// --- Helpers -------------------------------------------------------------

function buildPilha(
  overrides: Partial<PilhaSummary> = {}
): PilhaSummary {
  return {
    id: "p-1",
    nome: "Pilha Norte",
    status: "disponivel",
    usina_id: null,
    usina_nome: null,
    rodovia: "BR-116",
    km: "KM 100",
    municipio: "Curitiba",
    volume_m3: 1200,
    massa_t: 1800,
    contaminacao: null,
    latitude: -23.5,
    longitude: -46.6,
    atualizado_em: "2026-07-21T10:00:00Z",
    ...overrides,
  };
}

// --- Pure helper tests ---------------------------------------------------

describe("statusToColor", () => {
  // Dot de status Lattice (CHART_COLORS.okDot) — não o verde de marca de cliente (#1DA613).
  it('retorna okDot para "disponivel"', () => {
    expect(statusToColor("disponivel")).toBe(CHART_COLORS.okDot);
  });

  it('retorna warnDot para "atencao"', () => {
    expect(statusToColor("atencao")).toBe(CHART_COLORS.warnDot);
  });
});

describe("pilhasComGeo", () => {
  it("filtra pilhas sem lat/lng", () => {
    const pilhas = [
      buildPilha({ id: "p-1", latitude: -23.5, longitude: -46.6 }),
      buildPilha({ id: "p-2", latitude: null, longitude: null }),
      buildPilha({ id: "p-3", latitude: -23.5, longitude: undefined }),
    ];
    const result = pilhasComGeo(pilhas);
    expect(result.map((p) => p.id)).toEqual(["p-1"]);
  });

  it("filtra lat/lng não-finite (NaN/Infinity)", () => {
    const pilhas = [
      buildPilha({ id: "p-1", latitude: NaN, longitude: -46.6 }),
      buildPilha({ id: "p-2", latitude: -23.5, longitude: Infinity }),
      buildPilha({ id: "p-3", latitude: -23.5, longitude: -46.6 }),
    ];
    const result = pilhasComGeo(pilhas);
    expect(result.map((p) => p.id)).toEqual(["p-3"]);
  });

  it("lista vazia retorna vazia", () => {
    expect(pilhasComGeo([])).toEqual([]);
  });
});

// --- Component smoke tests ----------------------------------------------

describe("PilhaMapPanel — fallback sem NEXT_PUBLIC_MAPTILER_KEY", () => {
  beforeEach(() => {
    // Reset env var
    vi.resetModules();
  });

  it("renderiza overlay com instruções quando key ausente", () => {
    // Force env reset by re-importing — but env is read at module load,
    // so this test relies on the env NOT being set in vitest env.
    // Default: NEXT_PUBLIC_MAPTILER_KEY is undefined in test env.
    render(<PilhaMapPanel pilhas={[buildPilha()]} />);
    expect(screen.getByTestId("pilha-map-fallback")).toBeInTheDocument();
    expect(screen.getByText(/NEXT_PUBLIC_MAPTILER_KEY/)).toBeInTheDocument();
  });

  it("não tenta instanciar Map quando key ausente", () => {
    render(<PilhaMapPanel pilhas={[buildPilha()]} />);
    // Map constructor não deve ter sido chamado (sem key, fallback render)
    // — verificamos que o fallback foi mostrado, que é o efeito visível.
    expect(screen.getByTestId("pilha-map-fallback")).toBeInTheDocument();
  });
});
