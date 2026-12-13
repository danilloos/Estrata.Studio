/**
 * Paleta dos lotes na etapa Lotes (T-169 f5). Módulo sem "use client" de
 * propósito: é usado pelo mapa (client) E pela lista de lotes (server) — a
 * cor de cada lote tem de ser a mesma nos dois.
 */
/** Cores dos lotes (ciclam além de 8); lacuna tem cor própria. */
const CORES_LOTE = ["#0b6e6e", "#1f4e79", "#7a5c00", "#5b2c83", "#2e7d32", "#8d3b72", "#37474f", "#b85c00"];
export const COR_LACUNA = "#c62828";
export const COR_UNICA = "#0b6e6e";

/** Cor de cada lote por ordem de código — a mesma no mapa e na lista de lotes. */
export function paletaDosLotes(codigos: string[]): Record<string, string> {
  return Object.fromEntries(
    [...new Set(codigos)].sort().map((c, i) => [c, CORES_LOTE[i % CORES_LOTE.length]])
  );
}

