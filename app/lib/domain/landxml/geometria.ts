// Geometria do eixo: posição por estaca, amostragem e cota do terreno. Cálculo puro.

import type { Alinhamento, Elemento, PerfilTerreno, Ponto, PontoEixo } from "./tipos";

/** Tolerância (m) para a estaca cair nas pontas do alinhamento por erro de arredondamento. */
const EPS = 1e-6;

export function fimDoAlinhamento(a: Alinhamento): number {
  const ult = a.elementos[a.elementos.length - 1];
  return ult ? ult.estacaInicial + ult.comprimento : a.estacaInicial;
}

function posicaoNoElemento(el: Elemento, estaca: number): Ponto {
  const s = Math.min(Math.max(estaca - el.estacaInicial, 0), el.comprimento);
  if (el.tipo === "reta") {
    const t = el.comprimento > 0 ? s / el.comprimento : 0;
    return {
      norte: el.inicio.norte + (el.fim.norte - el.inicio.norte) * t,
      leste: el.inicio.leste + (el.fim.leste - el.inicio.leste) * t,
    };
  }
  // Arco: ângulo medido de Leste para Norte (θ = atan2(ΔN, ΔL)). ccw aumenta θ, cw diminui.
  const teta0 = Math.atan2(el.inicio.norte - el.centro.norte, el.inicio.leste - el.centro.leste);
  const giro = (s / el.raio) * (el.sentido === "ccw" ? 1 : -1);
  return {
    norte: el.centro.norte + el.raio * Math.sin(teta0 + giro),
    leste: el.centro.leste + el.raio * Math.cos(teta0 + giro),
  };
}

/** Norte/Leste na estaca; null fora do alinhamento ou se o alinhamento tem erro. */
export function posicaoNaEstaca(a: Alinhamento, estaca: number): Ponto | null {
  if (a.erro || a.elementos.length === 0) return null;
  if (estaca < a.estacaInicial - EPS || estaca > fimDoAlinhamento(a) + EPS) return null;
  // Último elemento que começa até a estaca (na junção vale o seguinte; o fim cai no último).
  // Busca binária (alinhamento real tem milhares de elementos).
  let lo = 0;
  let hi = a.elementos.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (a.elementos[mid].estacaInicial <= estaca + EPS) lo = mid;
    else hi = mid - 1;
  }
  return posicaoNoElemento(a.elementos[lo], estaca);
}

/** Pontos do eixo a cada `passoM` metros, incluindo o fim. Vazio se o passo for inválido. */
export function amostrarEixo(a: Alinhamento, passoM: number): PontoEixo[] {
  if (a.erro || a.elementos.length === 0 || !(passoM > 0)) return [];
  const fim = fimDoAlinhamento(a);
  const saida: PontoEixo[] = [];
  const n = Math.floor((fim - a.estacaInicial) / passoM + EPS);
  for (let k = 0; k <= n; k++) {
    const estaca = a.estacaInicial + k * passoM;
    const p = posicaoNaEstaca(a, estaca);
    if (p) saida.push({ estaca, ...p });
  }
  const ultima = saida[saida.length - 1];
  if (!ultima || fim - ultima.estaca > EPS) {
    const p = posicaoNaEstaca(a, fim);
    if (p) saida.push({ estaca: fim, ...p });
  }
  return saida;
}

/** Cota do terreno por interpolação linear; null fora do intervalo do perfil. */
export function cotaNaEstaca(perfil: PerfilTerreno, estaca: number): number | null {
  const p = perfil.pontos;
  if (p.length === 0 || estaca < p[0].estaca || estaca > p[p.length - 1].estaca) return null;
  // Busca binária do primeiro ponto com estaca >= alvo.
  let lo = 0;
  let hi = p.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (p[mid].estaca < estaca) lo = mid + 1;
    else hi = mid;
  }
  if (p[lo].estaca === estaca || lo === 0) return p[lo].cota;
  const a = p[lo - 1];
  const b = p[lo];
  const dx = b.estaca - a.estaca;
  return dx > 0 ? a.cota + ((b.cota - a.cota) * (estaca - a.estaca)) / dx : b.cota;
}
