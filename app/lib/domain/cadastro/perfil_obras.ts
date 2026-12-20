/**
 * Perfil do terreno com obra de arte (cálculo puro). A cota gravada num vão de ponte ou viaduto é do fundo do vale, não do
 * tabuleiro: no intervalo da obra (com folga de 10 m em cada ponta) a linha do terreno é interrompida e o desenho mostra
 * uma barra com o nome. A passarela só ganha a barra. A cota continua gravada; este cálculo só decide o que desenhar.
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

/** Folga de 10 m em cada ponta da obra, só para o corte da linha do terreno; a barra mostra o comprimento real. */
export const FOLGA_OBRA_KM = 0.01;

/** Só estes tipos interrompem a linha do terreno. A passarela aparece como barra e a linha passa por baixo. */
export const TIPOS_OBRA_QUE_INTERROMPEM: readonly string[] = ["ponte", "viaduto"];

/** Os pontos vêm em ordem de km. Ponto dentro do intervalo de uma ponte ou viaduto, mais a folga nas duas pontas (limites incluídos), sai da linha. */
export function cortarTerrenoPorObras(terreno: readonly PontoXY[], obras: readonly ObraDeArte[], folgaKm = FOLGA_OBRA_KM): TerrenoComObras {
  const barras = [...obras].sort((a, b) => a.kmInicial - b.kmInicial);
  const micro = (x: number) => Math.round(x * 1e6) / 1e6;
  const cortes = barras
    .filter((o) => TIPOS_OBRA_QUE_INTERROMPEM.includes(o.tipo))
    .map((o) => ({ ini: micro(o.kmInicial - folgaKm), fim: micro(o.kmFinal + folgaKm) }));
  const dentro = (km: number) => cortes.some((c) => km >= c.ini && km <= c.fim);
  // Obra entre dois pontos vizinhos (sem ponto dentro dela) também corta: a linha não passa por cima do vão.
  const obraEntre = (a: number, b: number) => cortes.some((c) => c.ini < b && c.fim > a);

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
