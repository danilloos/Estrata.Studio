/**
 * Divergência entre a extensão do inventário de uma obra de arte e o comprimento entre os km dela (cálculo puro).
 * Avisa quando a diferença passa de 10 m ou de 10 % da extensão do inventário, o que for maior.
 */

export const LIMITE_DIVERGENCIA_M = 10;
export const LIMITE_DIVERGENCIA_PCT = 10;

export interface DivergenciaExtensao {
  /** Comprimento entre o km final e o km inicial, em metros, com 2 casas. */
  comprimentoM: number;
  /** Diferença absoluta entre o inventário e o comprimento, em metros, com 2 casas. */
  diferencaM: number;
  /** O maior entre 10 m e 10 % da extensão do inventário. */
  limiteM: number;
  /** Diferença maior que o limite (igual ao limite não avisa). */
  diverge: boolean;
}

const duasCasas = (v: number) => Math.round(v * 100) / 100;

/** Sem extensão no inventário (passarela sem dado) não há o que comparar: devolve `null`. */
export function divergenciaExtensao(obra: {
  extensaoM: number | null | undefined;
  kmInicial: number;
  kmFinal: number;
}): DivergenciaExtensao | null {
  if (obra.extensaoM == null) return null;
  const comprimentoM = duasCasas((obra.kmFinal - obra.kmInicial) * 1000);
  const diferencaM = duasCasas(Math.abs(obra.extensaoM - comprimentoM));
  const limiteM = duasCasas(Math.max(LIMITE_DIVERGENCIA_M, (obra.extensaoM * LIMITE_DIVERGENCIA_PCT) / 100));
  return { comprimentoM, diferencaM, limiteM, diverge: diferencaM > limiteM };
}
