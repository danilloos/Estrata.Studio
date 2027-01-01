/** O mapa criado antes de a caixa ter largura nasce com 400 px: ao carregar, ele mede a caixa de novo. */
import { it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

const h = vi.hoisted(() => ({ carregou: null as null | (() => void), resize: vi.fn() }));

vi.mock("@/lib/hooks/useBasemap", () => ({
  useBasemap: () => ({ BASEMAPS: { ruas: "estilo" }, basemap: "ruas", setBasemap: () => {} }),
  useAplicarBasemap: () => {},
}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/lib/maplibre", () => {
  class Mapa {
    resize = h.resize;
    once(evento: string, fn: () => void) {
      if (evento === "load") h.carregou = fn;
    }
    on() {}
    off() {}
    addControl() {}
    remove() {}
    isStyleLoaded() {
      return false;
    }
  }
  class Popup {
    remove() {}
  }
  return { maplibregl: { Map: Mapa, Marker: class {}, NavigationControl: class {}, Popup } };
});

import { HomeMap } from "../HomeMap";

it("ao carregar, mede a caixa de novo", () => {
  render(<HomeMap obraNc={null} trechos={[]} alertas={[]} />);
  expect(h.carregou).not.toBeNull();
  expect(h.resize).not.toHaveBeenCalled();
  h.carregou!();
  expect(h.resize).toHaveBeenCalledTimes(1);
});
