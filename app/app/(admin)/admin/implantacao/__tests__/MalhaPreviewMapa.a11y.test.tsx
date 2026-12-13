import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import axe from "axe-core";

/**
 * D-A (validação em produção, 2026-09-28): o MapLibre injeta
 * botões de controle e um canvas focável DENTRO do container. Com
 * `role="img"` isso vira `nested-interactive` (serious) no axe — e os testes
 * com mock "mudo" do maplibre nunca viam os controles. Este mock injeta um
 * `<button>` no container para reproduzir o que o mapa real faz.
 */
vi.mock("maplibre-gl", () => {
  class Map {
    constructor({ container }: { container: HTMLElement }) {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.setAttribute("aria-label", "Aumentar zoom");
      container.appendChild(botao);
    }
    on() {}
    addSource() {}
    addLayer() {}
    remove() {}
  }
  class LngLatBounds {
    extend() {
      return this;
    }
  }
  // maplibre-gl 6: `import * as maplibregl` lê os exports nomeados.
  return { default: { Map, LngLatBounds }, Map, LngLatBounds };
});

vi.mock("@/lib/maptiler", () => ({
  maptilerStyleUrl: () => "https://tiles.example/style.json",
}));

import { MalhaPreviewMapa } from "../MalhaPreviewMapa";

describe("MalhaPreviewMapa — acessibilidade (D-A)", () => {
  it("container do mapa com controles não gera nested-interactive", async () => {
    const { getByTestId } = render(<MalhaPreviewMapa pontos={[{ lon: -46.6, lat: -23.5 }]} />);
    const container = getByTestId("malha-previa-mapa");
    expect(container.querySelector("button")).not.toBeNull();

    const resultado = await axe.run(container, { runOnly: ["nested-interactive"] });

    expect(resultado.violations).toEqual([]);
    expect(container).toHaveAttribute("aria-label", "Prévia no mapa de 1 marcos");
  });
});
