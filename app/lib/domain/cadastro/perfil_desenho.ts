/**
 * Desenho do perfil da rodovia (cálculo puro): domínio dos dados visíveis, escala vertical automática ou com
 * "Exagero 10x", projeção de km e cota para as coordenadas do SVG, marcas dos eixos e escolha dos trechos vizinhos a
 * carregar antes de a pessoa pedir.
 *
 * Eixo horizontal: km SNV do trecho. Eixo vertical: cota em metros. O exagero vertical é a razão entre a escala vertical
 * (px por metro de cota) e a horizontal (px por metro de distância). Com 10x pedido, a altura do desenho acompanha a cota
 * (entre a mínima e a máxima); se nem a máxima comporta o perfil a 10x, o exagero real aparece por escrito, menor que 10.
 */

import { formatDecimalAte } from "../format";

export interface PontoXY {
  km: number;
  cota: number;
  /** Só no terreno: a linha não liga este ponto ao anterior (há um trecho sem medida entre os dois). */
  quebraAntes?: boolean;
}

export interface Dominio {
  kmMin: number;
  kmMax: number;
  cotaMin: number;
  cotaMax: number;
}

export interface Margem {
  esq: number;
  dir: number;
  topo: number;
  base: number;
}

export interface OpcoesEscala {
  /** Largura total do desenho, em unidades do SVG. */
  largura: number;
  /** Altura da área de desenho na escala automática. */
  alturaPadrao: number;
  alturaMin: number;
  alturaMax: number;
  margem: Margem;
  exagero10: boolean;
}

export interface Escala {
  kmIni: number;
  kmFim: number;
  cotaIni: number;
  cotaFim: number;
  plotLargura: number;
  plotAltura: number;
  /** Altura total do SVG (área de desenho mais margens). */
  altura: number;
  margem: Margem;
  /** Razão real entre a escala vertical e a horizontal. */
  exagero: number;
  /** Falso quando 10x foi pedido e o perfil não cabe nem na altura máxima. */
  exageroPedidoCabe: boolean;
}

/** Folga acima e abaixo da cota, como fração do intervalo de cota. */
const FOLGA = 0.08;
/** Intervalo mínimo desenhável: um ponto só ou cota constante não pode dividir por zero. */
const KM_MINIMO = 0.01;
const COTA_MINIMA = 1;

export function dominioDosPontos(series: readonly (readonly PontoXY[])[]): Dominio | null {
  const todos = series.flat();
  if (todos.length === 0) return null;
  const kms = todos.map((p) => p.km);
  const cotas = todos.map((p) => p.cota);
  return { kmMin: Math.min(...kms), kmMax: Math.max(...kms), cotaMin: Math.min(...cotas), cotaMax: Math.max(...cotas) };
}

const limitar = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

export function calcularEscala(dom: Dominio, o: OpcoesEscala): Escala {
  const plotLargura = o.largura - o.margem.esq - o.margem.dir;

  let kmIni = dom.kmMin;
  let kmFim = dom.kmMax;
  if (kmFim - kmIni < KM_MINIMO) {
    const meio = (kmIni + kmFim) / 2;
    kmIni = meio - KM_MINIMO / 2;
    kmFim = meio + KM_MINIMO / 2;
  }
  const pxPorMetroH = plotLargura / ((kmFim - kmIni) * 1000);

  const meioCota = (dom.cotaMin + dom.cotaMax) / 2;
  const intervalo = Math.max(dom.cotaMax - dom.cotaMin, COTA_MINIMA);
  const comFolga = intervalo * (1 + 2 * FOLGA);

  let plotAltura = o.alturaPadrao;
  let vao = comFolga;
  let exageroPedidoCabe = true;
  if (o.exagero10) {
    const pxPorMetroV = pxPorMetroH * 10;
    const preciso = comFolga * pxPorMetroV;
    plotAltura = limitar(preciso, o.alturaMin, o.alturaMax);
    if (preciso > o.alturaMax) exageroPedidoCabe = false;
    // Altura mínima: a janela de cota se abre ao redor do perfil e a escala segue 10x. Altura máxima: a janela é o perfil
    // com folga e o exagero real fica menor que 10.
    vao = preciso < o.alturaMin ? plotAltura / pxPorMetroV : comFolga;
  }

  const cotaIni = meioCota - vao / 2;
  const cotaFim = meioCota + vao / 2;
  return {
    kmIni,
    kmFim,
    cotaIni,
    cotaFim,
    plotLargura,
    plotAltura,
    altura: plotAltura + o.margem.topo + o.margem.base,
    margem: o.margem,
    exagero: plotAltura / vao / pxPorMetroH,
    exageroPedidoCabe,
  };
}

export function projetar(e: Escala, km: number, cota: number): { x: number; y: number } {
  return {
    x: e.margem.esq + ((km - e.kmIni) / (e.kmFim - e.kmIni)) * e.plotLargura,
    y: e.margem.topo + (1 - (cota - e.cotaIni) / (e.cotaFim - e.cotaIni)) * e.plotAltura,
  };
}

/** A frase que a tela mostra sempre, com o exagero em uso. */
export function textoExagero(e: Pick<Escala, "exagero" | "exageroPedidoCabe">, pediu10x: boolean): string {
  const n = `${formatDecimalAte(e.exagero, 1)}x`;
  if (!pediu10x) return `Exagero vertical: ${n} (automático)`;
  return e.exageroPedidoCabe ? `Exagero vertical: ${n}` : `Exagero vertical: ${n} (o perfil não cabe a 10x)`;
}

/** Marcas redondas (1, 2, 5 × potência de 10) dentro de [min, max], perto de `alvo` marcas. */
export function passosDoEixo(min: number, max: number, alvo: number): number[] {
  const bruto = (max - min) / Math.max(alvo, 1);
  if (!(bruto > 0)) return [min];
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 5, 10].map((m) => m * pot).find((p) => p >= bruto) ?? 10 * pot;
  const casas = Math.max(0, -Math.floor(Math.log10(passo)) + 1);
  const marcas: number[] = [];
  for (let v = Math.ceil(min / passo - 1e-9) * passo; v <= max + 1e-9; v += passo) {
    marcas.push(Number(v.toFixed(casas)));
  }
  return marcas;
}

/** Índices dos trechos vizinhos a carregar em segundo plano: o anterior e o seguinte, quando existem. */
export function trechosParaPrecarregar(indice: number, total: number): number[] {
  if (!Number.isInteger(indice) || indice < 0 || indice >= total) return [];
  return [indice - 1, indice + 1].filter((i) => i >= 0 && i < total);
}
