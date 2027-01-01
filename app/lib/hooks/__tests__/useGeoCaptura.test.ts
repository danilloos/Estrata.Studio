import { describe, it, expect, vi, afterEach } from "vitest";
import { useGeoCaptura } from "../useGeoCaptura";

const originalGeolocation = navigator.geolocation;

afterEach(() => {
  Object.defineProperty(navigator, "geolocation", { value: originalGeolocation, configurable: true });
});

describe("useGeoCaptura", () => {
  it("resolve lat/lng quando geolocation concede posição", async () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (success: PositionCallback) => {
          success({ coords: { latitude: -23.5, longitude: -46.6 } } as GeolocationPosition);
        },
      },
    });

    const capturarGeo = useGeoCaptura();
    const geo = await capturarGeo();
    expect(geo).toEqual({ lat: -23.5, lng: -46.6 });
  });

  it("resolve null/null quando usuário nega permissão", async () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (_success: PositionCallback, error: PositionErrorCallback) => {
          error({ code: 1, message: "denied" } as GeolocationPositionError);
        },
      },
    });

    const capturarGeo = useGeoCaptura();
    const geo = await capturarGeo();
    expect(geo).toEqual({ lat: null, lng: null });
  });

  it("não espera para sempre o pedido de permissão que a pessoa não respondeu", async () => {
    vi.useFakeTimers();
    try {
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: { getCurrentPosition: () => {} },
      });
      const fim = vi.fn();
      void useGeoCaptura()().then(fim);
      await vi.advanceTimersByTimeAsync(5000);
      expect(fim).toHaveBeenCalledWith({ lat: null, lng: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it("resolve null/null quando navigator.geolocation está ausente", async () => {
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
    const capturarGeo = useGeoCaptura();
    const geo = await capturarGeo();
    expect(geo).toEqual({ lat: null, lng: null });
  });
});
