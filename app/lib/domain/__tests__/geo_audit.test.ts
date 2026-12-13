import { describe, it, expect } from "vitest";
import { buildGeoAuditPayload } from "../geo_audit";

describe("buildGeoAuditPayload", () => {
  it("propaga lat/lng quando geo presente", () => {
    expect(buildGeoAuditPayload({ lat: -23.5, lng: -46.6 })).toEqual({
      capturado_lat: -23.5,
      capturado_lng: -46.6,
    });
  });

  it("retorna null/null quando geo é null", () => {
    expect(buildGeoAuditPayload(null)).toEqual({ capturado_lat: null, capturado_lng: null });
  });

  it("retorna null/null quando geo é undefined", () => {
    expect(buildGeoAuditPayload(undefined)).toEqual({ capturado_lat: null, capturado_lng: null });
  });

  it("normaliza campos ausentes dentro de geo pra null", () => {
    expect(buildGeoAuditPayload({ lat: null, lng: null })).toEqual({ capturado_lat: null, capturado_lng: null });
  });
});
