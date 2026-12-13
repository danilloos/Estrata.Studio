export interface Coordenadas {
  latitude: number;
  longitude: number;
}

/**
 * Padrões de URL do Google Maps que carregam lat/lng explícitas. Cobre os
 * formatos mais comuns: `@lat,lng,zoom`, `?q=lat,lng`/`?ll=lat,lng`, o par
 * `!3d..!4d..` da view 3D, e `/place/lat,lng` ou `/place/Nome/@lat,lng`.
 * Não resolve links curtos (`maps.app.goo.gl`) — isso exige seguir o
 * redirect, que só pode acontecer no servidor (CORS) — ver
 * `app/api/mapas/resolver-coordenadas/route.ts`.
 */
const PADROES_COORD = [
  /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
  /[?&](?:q|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
  /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
  /\/place\/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
];

/** Extrai lat/lng de uma URL do Google Maps já expandida (não segue redirect). */
export function parseCoordsFromMapsUrl(url: string | null | undefined): Coordenadas | null {
  if (!url) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    decoded = url;
  }
  for (const padrao of PADROES_COORD) {
    const match = decoded.match(padrao);
    if (match) {
      const latitude = Number(match[1]);
      const longitude = Number(match[2]);
      if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
        return { latitude, longitude };
      }
    }
  }
  return null;
}

/** Hosts do Google aceitos pra seguir redirect — protege contra SSRF via link arbitrário. */
const GOOGLE_MAPS_HOSTS = new Set([
  "google.com",
  "www.google.com",
  "maps.google.com",
  "goo.gl",
  "maps.app.goo.gl",
]);

export function isGoogleMapsHost(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const { hostname } = new URL(url);
    return GOOGLE_MAPS_HOSTS.has(hostname.toLowerCase());
  } catch {
    return false;
  }
}
