import type { GeoCaptura } from "@/lib/hooks/useGeoCaptura";

/**
 * Payload de geo-auditoria a espalhar num insert/update — infra de
 * geo-auditoria (2026-08-21, migration 0037). Mesmo espírito de
 * `lib/form/parse-form-value.ts` (T-47): 1 helper, N chamadas, sem duplicar
 * a forma do objeto em cada `queries.ts`.
 */
export interface GeoAuditPayload {
  capturado_lat: number | null;
  capturado_lng: number | null;
}

export function buildGeoAuditPayload(geo: GeoCaptura | null | undefined): GeoAuditPayload {
  return {
    capturado_lat: geo?.lat ?? null,
    capturado_lng: geo?.lng ?? null,
  };
}
