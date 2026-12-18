// Marcos de km ao longo de um alinhamento: um ponto em cada estaca múltipla do passo, mais o início e o fim. Cálculo puro;
// as coordenadas ficam no sistema do arquivo (sem reprojeção).

import { fimDoAlinhamento, posicaoNaEstaca } from "./geometria";
import type { Alinhamento } from "./tipos";

/** Tolerância (m) para uma estaca cair num múltiplo do passo, ou no fim, por erro de arredondamento. */
const EPS = 1e-6;

export interface Marco {
  /** Estaca em km, com 3 casas. */
  km: number;
  /** Leste. */
  x: number;
  /** Norte. */
  y: number;
}

/** Marcos a cada `passoM` metros de estaca: o início, cada múltiplo do passo e o fim (uma vez). Vazio se o alinhamento tem erro ou o passo é inválido. */
export function marcosDoAlinhamento(a: Alinhamento, passoM: number): Marco[] {
  if (a.erro || a.elementos.length === 0 || !(passoM > 0)) return [];
  const fim = fimDoAlinhamento(a);
  const estacas = [a.estacaInicial];
  for (let k = Math.floor(a.estacaInicial / passoM + EPS) + 1; k * passoM < fim - EPS; k++) estacas.push(k * passoM);
  if (fim - a.estacaInicial > EPS) estacas.push(fim);
  const saida: Marco[] = [];
  for (const estaca of estacas) {
    const p = posicaoNaEstaca(a, estaca);
    // 3 casas do km = metro inteiro.
    if (p) saida.push({ km: Math.round(estaca) / 1000, x: p.leste, y: p.norte });
  }
  return saida;
}
