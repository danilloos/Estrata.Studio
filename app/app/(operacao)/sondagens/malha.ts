import type * as GeoJSON from "geojson";

/**
 * Eixo da malha para o mapa de sondagens (SPECS §Sondagens §7): uma linha por
 * rodovia, na ordem do km, a partir dos marcos de `lerMarcosParaParticao`.
 * Lacuna de km entre marcos consecutivos quebra a linha, para não riscar uma
 * reta sobre trecho sem malha.
 */

export interface MarcoDoEixo {
  rodovia: string;
  km: number;
  lon: number;
  lat: number;
}

/** Marcos da malha ficam a ~100 m a 1 km; acima disso é trecho sem malha. */
const LACUNA_MAX_KM = 2;

export type LinhasDaMalha = GeoJSON.FeatureCollection<GeoJSON.LineString, { rodovia: string }>;

export function linhasDaMalha(marcos: readonly MarcoDoEixo[]): LinhasDaMalha {
  const porRodovia = new Map<string, MarcoDoEixo[]>();
  for (const m of marcos) {
    if (!Number.isFinite(m.lon) || !Number.isFinite(m.lat)) continue;
    const lista = porRodovia.get(m.rodovia);
    if (lista) lista.push(m);
    else porRodovia.set(m.rodovia, [m]);
  }

  const features: LinhasDaMalha["features"] = [];
  for (const [rodovia, lista] of porRodovia) {
    const ordenada = [...lista].sort((a, b) => a.km - b.km);
    let trecho: MarcoDoEixo[] = [];
    const fechar = () => {
      if (trecho.length >= 2) {
        features.push({
          type: "Feature",
          properties: { rodovia },
          geometry: { type: "LineString", coordinates: trecho.map((m) => [m.lon, m.lat]) },
        });
      }
      trecho = [];
    };
    for (const m of ordenada) {
      const anterior = trecho[trecho.length - 1];
      if (anterior && m.km - anterior.km > LACUNA_MAX_KM) fechar();
      trecho.push(m);
    }
    fechar();
  }
  return { type: "FeatureCollection", features };
}
