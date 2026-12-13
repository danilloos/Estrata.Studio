/**
 * T-177: o popup do mapa de jazidas era montado com `setHTML` e texto
 * digitado pelo usuário (código, nome curto) — injeção de HTML, e o caminho
 * exato do bypass do `DOM.sanitize` do maplibre (GHSA crítico). Agora é DOM
 * com `textContent`.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("maplibre-gl", () => ({ default: {} }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

import { popupJazida } from "../JazidasMapaGerencial";

describe("popupJazida", () => {
  it("texto do usuário vira texto, não marcação", () => {
    const el = popupJazida({
      codigo: "J-01",
      nome_curto: '<img src=x onerror="alert(1)">',
      conclusao_viabilidade: "viavel",
    } as never);
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(el.querySelector("strong")?.textContent).toBe("J-01");
  });
});
