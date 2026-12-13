/**
 * T-216 (SPECS §Home-Obras §16.3) — tamanho dos marcadores do mapa em função do zoom.
 * Decisão do usuário: o marcador fica MENOR à medida que o zoom aumenta (aproxima).
 */
export const ESCALA_ZOOM = {
  /** Até este zoom (vista geral) o marcador tem o tamanho cheio. */
  zoomLonge: 6,
  /** A partir deste zoom o marcador tem o tamanho mínimo. */
  zoomPerto: 14,
  fatorLonge: 1,
  /** Piso: 32 px × 0,6 ≈ 19 px, ainda legível e tocável. */
  fatorPerto: 0.6,
} as const;

/** Expressão `interpolate` do maplibre: `base` no zoom de longe até `base × fatorPerto` de perto. */
export function exprPorZoom(base: number): unknown[] {
  const { zoomLonge, zoomPerto, fatorLonge, fatorPerto } = ESCALA_ZOOM;
  return ["interpolate", ["linear"], ["zoom"], zoomLonge, base * fatorLonge, zoomPerto, base * fatorPerto];
}
