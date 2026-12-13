import { describe, it, expect } from "vitest";
import { isGoogleMapsHost, parseCoordsFromMapsUrl } from "../google-maps";

describe("parseCoordsFromMapsUrl", () => {
  it("formato @lat,lng,zoom", () => {
    expect(
      parseCoordsFromMapsUrl("https://www.google.com/maps/@-23.5505199,-46.6333094,15z")
    ).toEqual({ latitude: -23.5505199, longitude: -46.6333094 });
  });

  it("formato ?q=lat,lng", () => {
    expect(parseCoordsFromMapsUrl("https://maps.google.com/?q=-23.55,-46.63")).toEqual({
      latitude: -23.55,
      longitude: -46.63,
    });
  });

  it("formato ?ll=lat,lng", () => {
    expect(parseCoordsFromMapsUrl("https://maps.google.com/?ll=-23.55,-46.63")).toEqual({
      latitude: -23.55,
      longitude: -46.63,
    });
  });

  it("formato !3d!4d (view 3D) quando não há @lat,lng na mesma URL", () => {
    expect(
      parseCoordsFromMapsUrl("https://www.google.com/maps/place/X/data=!3d-23.5505199!4d-46.6333094")
    ).toEqual({ latitude: -23.5505199, longitude: -46.6333094 });
  });

  it("com @lat,lng E !3d!4d na mesma URL, @ ganha (primeiro padrão da lista)", () => {
    expect(
      parseCoordsFromMapsUrl(
        "https://www.google.com/maps/place/X/@-23.5,-46.6,17z/data=!3m1!4b1!4m5!3m4!1s0x0!8m2!3d-23.5505199!4d-46.6333094"
      )
    ).toEqual({ latitude: -23.5, longitude: -46.6 });
  });

  it("formato /place/lat,lng", () => {
    expect(
      parseCoordsFromMapsUrl("https://www.google.com/maps/place/-23.5505199,-46.6333094")
    ).toEqual({ latitude: -23.5505199, longitude: -46.6333094 });
  });

  it("URL sem coordenada → null", () => {
    expect(parseCoordsFromMapsUrl("https://www.google.com/maps/place/São+Paulo")).toBeNull();
  });

  it("link curto (goo.gl) → null (precisa do resolver server-side)", () => {
    expect(parseCoordsFromMapsUrl("https://maps.app.goo.gl/abc123")).toBeNull();
  });

  it("string vazia/null/undefined → null", () => {
    expect(parseCoordsFromMapsUrl("")).toBeNull();
    expect(parseCoordsFromMapsUrl(null)).toBeNull();
    expect(parseCoordsFromMapsUrl(undefined)).toBeNull();
  });

  it("URL malformada (decodeURIComponent falha) não derruba, usa a string crua", () => {
    expect(parseCoordsFromMapsUrl("%E0%A4%A@-23.5,-46.6")).toEqual({
      latitude: -23.5,
      longitude: -46.6,
    });
  });
});

describe("isGoogleMapsHost", () => {
  it("aceita hosts do Google Maps", () => {
    expect(isGoogleMapsHost("https://www.google.com/maps/@-23.5,-46.6")).toBe(true);
    expect(isGoogleMapsHost("https://maps.app.goo.gl/abc123")).toBe(true);
    expect(isGoogleMapsHost("https://goo.gl/abc123")).toBe(true);
    expect(isGoogleMapsHost("https://maps.google.com/?q=-23.5,-46.6")).toBe(true);
  });

  it("rejeita hosts arbitrários (proteção anti-SSRF)", () => {
    expect(isGoogleMapsHost("https://evil.example.com/@-23.5,-46.6")).toBe(false);
    expect(isGoogleMapsHost("https://google.com.evil.com")).toBe(false);
  });

  it("URL malformada/vazia → false", () => {
    expect(isGoogleMapsHost("não é uma url")).toBe(false);
    expect(isGoogleMapsHost("")).toBe(false);
    expect(isGoogleMapsHost(null)).toBe(false);
  });
});
