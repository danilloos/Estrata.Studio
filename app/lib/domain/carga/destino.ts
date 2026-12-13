/**
 * Destino da carga (T-250 fatia 4a, L30). Puro; espelha a conferência de
 * `registrar_saida` (migration 0138): rodovia comparada sem caixa, km dentro de
 * [km inicial, km final] de algum trecho da rodovia (trecho pontual: km final = inicial).
 * Fora → aviso (não bloqueia).
 */
export interface TrechoDestino {
  rodovia: string;
  kmInicial: number;
  kmFinal: number;
}

export function rodoviasDosTrechos(trechos: readonly TrechoDestino[]): string[] {
  return [...new Set(trechos.map((t) => t.rodovia.trim().toUpperCase()))].sort();
}

export function kmDentroDoTrecho(trechos: readonly TrechoDestino[], rodovia: string, km: number): boolean {
  const r = rodovia.trim().toUpperCase();
  return trechos.some((t) => t.rodovia.trim().toUpperCase() === r && km >= t.kmInicial && km <= t.kmFinal);
}
