import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const maptilerStyleUrl = vi.fn((mapa: string) => `https://tiles/${mapa}`);
vi.mock("@/lib/maptiler", () => ({
  maptilerStyleUrl: (m: string) => maptilerStyleUrl(m),
}));

import { useAplicarBasemap, useBasemap } from "../useBasemap";

beforeEach(() => maptilerStyleUrl.mockClear());

type MapaFake = { setStyle(url: string): unknown } | null;

function useBasemapAplicado(mapRef: { current: MapaFake }) {
  const r = useBasemap();
  useAplicarBasemap(mapRef, r.BASEMAPS[r.basemap]);
  return r;
}

describe("useBasemap", () => {
  it("resolve os dois estilos na chamada e começa em Ruas", () => {
    const { result } = renderHook(() => useBasemap());
    expect(result.current.basemap).toBe("ruas");
    expect(result.current.BASEMAPS).toEqual({
      ruas: "https://tiles/streets-v2",
      satelite: "https://tiles/hybrid",
    });
  });
});

describe("useAplicarBasemap", () => {
  it("no mount com o mapa já criado aplica o estilo inicial (como o efeito original)", () => {
    const setStyle = vi.fn();
    renderHook(() => useBasemapAplicado({ current: { setStyle } }));
    expect(setStyle).toHaveBeenCalledWith("https://tiles/streets-v2");
  });

  it("trocar o basemap chama setStyle com a URL do novo estilo", () => {
    const setStyle = vi.fn();
    const { result } = renderHook(() => useBasemapAplicado({ current: { setStyle } }));
    setStyle.mockClear();
    act(() => result.current.setBasemap("satelite"));
    expect(setStyle).toHaveBeenCalledWith("https://tiles/hybrid");
  });

  it("sem mapa ou sem URL (chave ausente) não chama setStyle", () => {
    maptilerStyleUrl.mockReturnValue(null as never);
    const setStyle = vi.fn();
    const { result } = renderHook(() => useBasemapAplicado({ current: { setStyle } }));
    act(() => result.current.setBasemap("satelite"));
    expect(setStyle).not.toHaveBeenCalled();
    const { result: r2 } = renderHook(() => useBasemapAplicado({ current: null }));
    act(() => r2.current.setBasemap("satelite"));
  });
});
