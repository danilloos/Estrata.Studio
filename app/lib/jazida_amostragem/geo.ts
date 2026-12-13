/**
 * Geometria da malha de investigação — Etapa 2 (T-126,
 * procedimento de investigação de jazidas): 1 poço central + 4 satélites equidistantes em
 * cruz cardinal (N/S/E/W), raio default 30 m.
 *
 * Aproximação planar (graus por metro constantes na escala da malha, dezenas
 * de metros) — suficiente aqui; não é a mesma classe de problema do PostGIS
 * `st_makepoint`/`geography` usado nas queries de raio grande do projeto.
 */

const METROS_POR_GRAU_LATITUDE = 111_320;

export type PapelSatelite = "N" | "S" | "E" | "W";

export interface PontoSatelite {
  papel: PapelSatelite;
  latitude: number;
  longitude: number;
}

const RAIO_PADRAO_M = 30;

export function calcularPontosSatelite(
  centroLatitude: number,
  centroLongitude: number,
  raioM: number = RAIO_PADRAO_M
): PontoSatelite[] {
  const deltaLatGraus = raioM / METROS_POR_GRAU_LATITUDE;
  const metrosPorGrauLongitude =
    METROS_POR_GRAU_LATITUDE * Math.cos((centroLatitude * Math.PI) / 180);
  const deltaLngGraus = raioM / metrosPorGrauLongitude;

  return [
    { papel: "N", latitude: centroLatitude + deltaLatGraus, longitude: centroLongitude },
    { papel: "S", latitude: centroLatitude - deltaLatGraus, longitude: centroLongitude },
    { papel: "E", latitude: centroLatitude, longitude: centroLongitude + deltaLngGraus },
    { papel: "W", latitude: centroLatitude, longitude: centroLongitude - deltaLngGraus },
  ];
}
