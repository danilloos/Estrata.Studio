import { describe, it, expect, vi } from "vitest";

// O marcador guarda o elemento que recebeu; o teste clica nele como o navegador faria (evento que sobe).
vi.mock("maplibre-gl", () => {
  class Marker {
    elemento: HTMLElement;
    constructor(opcoes: { element: HTMLElement }) {
      this.elemento = opcoes.element;
    }
    setLngLat() {
      return this;
    }
    addTo(mapa: { container: HTMLElement }) {
      mapa.container.appendChild(this.elemento);
      return this;
    }
    remove() {}
  }
  // `lib/maplibre.ts` importa o pacote como namespace: os nomes saem na raiz, não em `default`.
  return { Map: class {}, Marker, NavigationControl: class {}, Popup: class {} };
});

import { syncCamada } from "../HomeMap";

describe("HomeMap: clique no marcador", () => {
  it("abre o balão e o clique não chega ao mapa (que fecharia o balão no mesmo instante)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const cliqueNoMapa = vi.fn();
    container.addEventListener("click", cliqueNoMapa);

    const popup = { setLngLat: vi.fn(), setDOMContent: vi.fn(), addTo: vi.fn() };
    popup.setLngLat.mockReturnValue(popup);
    popup.setDOMContent.mockReturnValue(popup);

    const grupo = new Map();
    syncCamada({
      map: { container } as never,
      popup: popup as never,
      grupo,
      ativo: true,
      itens: [
        { id: "obra-1", latitude: -10.5, longitude: -48.4, cor: "#22B8B5", buildPopup: () => document.createElement("div") },
      ],
    });

    const el = container.querySelector<HTMLElement>('[data-marker-id="obra-1"]');
    expect(el).not.toBeNull();
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(popup.addTo).toHaveBeenCalledTimes(1);
    expect(cliqueNoMapa).not.toHaveBeenCalled();
  });
});
