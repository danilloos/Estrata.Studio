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

import { HomeMap, corAlerta } from "../HomeMap";

describe("corAlerta", () => {
  it("danger → blockDot", () => {
    expect(corAlerta("danger")).toBe("#B3352E");
  });

  it("warning → warnDot", () => {
    expect(corAlerta("warning")).toBe("#D7A84A");
  });
});

describe("HomeMap", () => {
  it("sem NEXT_PUBLIC_MAPTILER_KEY, mostra fallback", () => {
    render(<HomeMap obraNc={null} trechos={[]} alertas={[]} />);
    expect(screen.getByTestId("home-map-fallback")).toBeInTheDocument();
    expect(screen.getByText(/Mapa indisponível/)).toBeInTheDocument();
  });
});
