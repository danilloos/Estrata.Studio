import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("maplibre-gl", () => ({
  default: {
    Map: class {},
    Marker: class {},
    NavigationControl: class {},
    Popup: class {},
  },
}));

import { HomeMap, corAlerta, rotuloCamada } from "../HomeMap";
import { CHART_COLORS } from "@/lib/theme/chart-colors";

describe("rotuloCamada (legenda do mapa)", () => {
  it("quem vê relatórios: 'Não conformidade'", () => {
    expect(rotuloCamada("nc", true)).toBe("Não conformidade");
  });

  it("campo (fiscal da usina, apontador): a camada que marca a obra se chama 'Obra'", () => {
    expect(rotuloCamada("nc", false)).toBe("Obra");
  });

  it("as outras camadas não mudam para ninguém", () => {
    expect(rotuloCamada("trechos", false)).toBe("Trechos");
    expect(rotuloCamada("alertas", false)).toBe("Alertas");
  });
});

describe("corAlerta", () => {
  it("danger → blockDot", () => {
    expect(corAlerta("danger")).toBe(CHART_COLORS.blockDot);
  });

  it("warning → warnDot", () => {
    expect(corAlerta("warning")).toBe(CHART_COLORS.warnDot);
  });
});

describe("HomeMap", () => {
  it("sem NEXT_PUBLIC_MAPTILER_KEY, mostra fallback", () => {
    render(<HomeMap obraNc={null} trechos={[]} alertas={[]} />);
    expect(screen.getByTestId("home-map-fallback")).toBeInTheDocument();
    expect(screen.getByText(/Mapa indisponível/)).toBeInTheDocument();
  });
});
