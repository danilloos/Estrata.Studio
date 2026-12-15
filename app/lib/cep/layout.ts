/**
 * Geometria calculada da carta de controle (pura, sem DOM).
 *
 * Os rótulos das linhas de referência NÃO ficam dentro da área de desenho: ficam numa calha reservada à
 * direita dela. As linhas (e a série) terminam na borda da área de desenho, então por construção nenhuma
 * linha passa por dentro da caixa de um rótulo. Um traço-guia liga o fim de cada linha ao seu rótulo.
 *
 * Regra de largura (quem cede): gráfico >= 480 px: rótulo longo ("Limite superior 101,00%"); senão rótulo
 * curto ("Lim. sup."); se com a calha a área de desenho ficaria menor que `LARGURA_MIN_PLOT`, sem calha e
 * sem rótulo no gráfico: as linhas se distinguem pelo traço e a legenda em texto traz nome e valor.
 * Sobram rótulos demais para a altura: cedem os de menor prioridade (`posicionarRotulos`).
 */
import {
  ALTURA_ROTULO,
  FOLGA_ROTULO,
  posicionarRotulos,
  type GrupoLinha,
  type LinhaReferencia,
} from "./carta";

export interface Retangulo { x: number; y: number; w: number; h: number }

export interface EntradaLayout {
  /** Largura do gráfico (contêiner), em pixels. */
  largura: number;
  altura: number;
  margem: { top: number; right: number; bottom: number; left: number };
  larguraEixoY: number;
  alturaEixoX: number;
  eixo: { min: number; max: number };
  grupos: readonly GrupoLinha[];
  valores: readonly number[];
  formatar: (v: number) => string;
}

export type ModoRotulo = "longo" | "curto" | "nenhum";

export interface RotuloLayout {
  grupo: number;
  texto: string;
  /** Caixa prevista do texto (largura estimada por caractere). */
  caixa: Retangulo;
  yCentro: number;
  yLinha: number;
  /** O rótulo saiu da altura da própria linha: o traço-guia fica inclinado. */
  deslocado: boolean;
}

export interface LayoutCarta {
  plot: { x0: number; x1: number; y0: number; y1: number };
  modo: ModoRotulo;
  /** Largura reservada à direita da área de desenho para os rótulos (0 sem rótulos). */
  calha: number;
  linhas: { chave: LinhaReferencia["chave"]; y: number; x0: number; x1: number }[];
  /** Um por grupo de linhas; `null` = sem rótulo no gráfico (cedeu ou modo "nenhum"). */
  rotulos: (RotuloLayout | null)[];
  serie: { x: number; y: number }[];
}

/** Menor largura da área de desenho com rótulos na calha. */
export const LARGURA_MIN_PLOT = 150;
/** Largura do gráfico a partir da qual o rótulo é o longo. */
export const LARGURA_ESTREITA = 480;
/** Espaço entre a borda da área de desenho e o rótulo (cabe o ponto da série, de raio 7). */
export const DISTANCIA_PLOT_ROTULO = 10;
/** Estimativa conservadora da largura do texto de 11 px em negrito (medido: 5,7 px por caractere). */
export const LARGURA_CARACTERE = 6;

/** Quem cede quando não cabem todos os rótulos: média e alvo primeiro, depois controle; a especificação fica. */
export const PRIORIDADE: Record<LinhaReferencia["chave"], number> = { lse: 3, lie: 3, ucl: 2, lcl: 2, media: 1, alvo: 1 };

export function calcularLayout(e: EntradaLayout): LayoutCarta {
  const x0 = e.margem.left + e.larguraEixoY;
  const y0 = e.margem.top;
  const y1 = e.altura - e.margem.bottom - e.alturaEixoX;
  const escala = (v: number) => y0 + ((e.eixo.max - v) / (e.eixo.max - e.eixo.min)) * (y1 - y0);

  const candidatos: ModoRotulo[] = e.largura >= LARGURA_ESTREITA ? ["longo", "curto"] : ["curto"];
  let modo: ModoRotulo = "nenhum";
  let calha = 0;
  let textos: string[] = [];
  for (const m of candidatos) {
    const t = e.grupos.map((g) => (m === "longo" ? `${g.rotulo} ${e.formatar(g.valor)}` : g.curto));
    const c = DISTANCIA_PLOT_ROTULO + Math.max(0, ...t.map((s) => s.length * LARGURA_CARACTERE)) + 4;
    if (e.largura - e.margem.right - c - x0 >= LARGURA_MIN_PLOT) {
      modo = m;
      calha = c;
      textos = t;
      break;
    }
  }
  const x1 = e.largura - e.margem.right - calha;

  const yLinhas = e.grupos.map((g) => escala(g.valor));
  const centros =
    modo === "nenhum"
      ? e.grupos.map(() => null)
      : posicionarRotulos(yLinhas, ALTURA_ROTULO, { min: y0, max: y1 }, FOLGA_ROTULO, e.grupos.map((g) => Math.max(...g.linhas.map((l) => PRIORIDADE[l.chave]))));

  return {
    plot: { x0, x1, y0, y1 },
    modo,
    calha,
    linhas: e.grupos.flatMap((g, i) => g.linhas.map((l) => ({ chave: l.chave, y: yLinhas[i], x0, x1 }))),
    rotulos: e.grupos.map((g, i) => {
      const yc = centros[i];
      if (yc === null) return null;
      return {
        grupo: i,
        texto: textos[i],
        caixa: { x: x1 + DISTANCIA_PLOT_ROTULO, y: yc - ALTURA_ROTULO / 2, w: textos[i].length * LARGURA_CARACTERE, h: ALTURA_ROTULO },
        yCentro: yc,
        yLinha: yLinhas[i],
        deslocado: Math.abs(yc - yLinhas[i]) > 1,
      };
    }),
    serie: e.valores.map((v, i) => ({ x: x0 + ((i + 0.5) * (x1 - x0)) / e.valores.length, y: escala(v) })),
  };
}
