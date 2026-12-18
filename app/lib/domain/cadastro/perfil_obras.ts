/**
 * Perfil do terreno com obra de arte (cálculo puro). A cota gravada num vão de ponte ou viaduto é do fundo do vale, não do
 * tabuleiro: no intervalo da obra a linha do terreno é interrompida e o desenho mostra uma barra com o nome. A cota
 * continua gravada; este cálculo só decide o que desenhar.
 */

import type { PontoXY } from "./perfil_desenho";

export interface ObraDeArte {
  kmInicial: number;
  kmFinal: number;
  nome: string;
  tipo: string;
}

export interface TerrenoComObras {
  /** Partes da linha do terreno, em ordem de km. Nenhuma liga um lado ao outro de uma obra. */
  segmentos: PontoXY[][];
  /** Barras a desenhar, em ordem de km inicial. */
  barras: ObraDeArte[];
}

/** Os pontos vêm em ordem de km. Ponto dentro de [kmInicial, kmFinal] (limites incluídos) sai da linha. */
export function cortarTerrenoPorObras(terreno: readonly PontoXY[], obras: readonly ObraDeArte[]): TerrenoComObras {
  const barras = [...obras].sort((a, b) => a.kmInicial - b.kmInicial);
  const dentro = (km: number) => barras.some((o) => km >= o.kmInicial && km <= o.kmFinal);
  // Obra entre dois pontos vizinhos (sem ponto dentro dela) também corta: a linha não passa por cima do vão.
  const obraEntre = (a: number, b: number) => barras.some((o) => o.kmInicial < b && o.kmFinal > a);

  const segmentos: PontoXY[][] = [];
  let atual: PontoXY[] = [];
  const fecha = () => {
    if (atual.length) segmentos.push(atual);
    atual = [];
  };
  let anterior: PontoXY | null = null;
  for (const p of terreno) {
    if (dentro(p.km)) {
      fecha();
      anterior = null;
      continue;
    }
    if (anterior && obraEntre(anterior.km, p.km)) fecha();
    atual.push(p);
    anterior = p;
  }
  fecha();
  return { segmentos, barras };
}
