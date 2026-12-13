/** Altura-alvo (px) do perfil no tooltip; furo mais fundo é comprimido. */
export const ALTURA_COMPACTA_PX = 240;
export const PX_POR_METRO_COMPACTO_MIN = 8;
export const PX_POR_METRO_COMPACTO_MAX = 40;

/** Escala vertical (px/m) do perfil compacto: cabe `profFinalM` em ~240 px, entre 8 e 40 px/m. */
export function escalaCompacta(profFinalM: number): number {
  const bruta = profFinalM > 0 ? ALTURA_COMPACTA_PX / profFinalM : PX_POR_METRO_COMPACTO_MAX;
  return Math.min(PX_POR_METRO_COMPACTO_MAX, Math.max(PX_POR_METRO_COMPACTO_MIN, bruta));
}

/** Distância mínima (px) entre dois rótulos de profundidade no perfil compacto. */
export const ROTULO_PROF_MIN_PX = 18;
const PASSOS_BASE_M = [1, 2, 5];

/** Menor passo "redondo" (1, 2, 5, 10, 20, 50… m) que deixa os rótulos de profundidade a `ROTULO_PROF_MIN_PX` ou mais. */
export function passoRotuloCompacto(pxPorMetro: number): number {
  for (let decada = 1; ; decada *= 10) {
    for (const base of PASSOS_BASE_M) {
      const passo = base * decada;
      if (passo * pxPorMetro >= ROTULO_PROF_MIN_PX) return passo;
    }
  }
}
