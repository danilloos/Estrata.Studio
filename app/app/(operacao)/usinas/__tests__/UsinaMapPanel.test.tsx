import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { UsinaMapPanel } from "../UsinaMapPanel";
import type { MapaUsinaEstoque } from "@/lib/mapas/schema";

// Mock maplibre-gl — WebGL não roda em JSDOM; smoke tests só do fallback.

vi.mock("maplibre-gl", () => ({
  default: {
    Map: vi.fn(),
    Marker: vi.fn(),
  },
}));

function buildUsina(overrides: Partial<MapaUsinaEstoque> = {}): MapaUsinaEstoque {
  return {
    usinaId: "usina-1",
    nome: "Usina A",
    latitude: -23.1,
    longitude: -46.1,
    ligante: "em_dia",
    saldoRapT: 18.5,
    saldoRapEstimado: false,
    ...overrides,
  };
}

describe("UsinaMapPanel — fallback sem NEXT_PUBLIC_MAPTILER_KEY", () => {
  it("renderiza overlay com instruções quando key ausente", () => {
    render(<UsinaMapPanel usinas={[buildUsina()]} />);
    expect(screen.getByTestId("usina-map-fallback")).toBeInTheDocument();
    expect(screen.getByText(/NEXT_PUBLIC_MAPTILER_KEY/)).toBeInTheDocument();
  });

  it("informa quantas usinas têm coordenada no fallback", () => {
    render(
      <UsinaMapPanel
        usinas={[
          buildUsina(),
          buildUsina({ usinaId: "usina-2", nome: "Usina B", latitude: null, longitude: null }),
        ]}
      />
    );
    expect(screen.getByText(/1 de 2 usinas com coordenada/)).toBeInTheDocument();
  });
});
