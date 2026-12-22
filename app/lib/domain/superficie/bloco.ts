/**
 * Codec puro do bloco de pontos medidos da superfície (formato SBL1 v1, desenho A.4 e C.2).
 * Unidade: dmm = 0,1 mm (10 000 dmm = 1 m). Bloco de 100 m = 1 000 000 dmm; célula de 10 m = 100 000 dmm.
 * A referência do formato é `fn_superficie_validar_bloco` na migration 0215: o que `montarBloco` gera ela aceita.
 */
import { BLOCO_FORMATO, BLOCO_LIMITES } from "./constantes";

const DMM_POR_M = 10000;
const LADO_BLOCO = 1000000;
const LADO_CELULA = 100000;
const CEL_POS = 36; // início do índice de 101 posições (4 bytes cada)
const CAIXA_POS = 12;

/** Ponto medido em metros (norte, leste e cota). */
export interface Ponto { norte: number; leste: number; cota: number }
/** Ponto dentro do bloco: norte e leste relativos ao canto, cota absoluta; tudo em dmm. */
export interface PontoRel { dn: number; de: number; dz: number }
export interface BlocoAgrupado { bn: number; be: number; parte: number; pontos: PontoRel[] }
export interface BlocoLido {
  n: number;
  caixa: { nMin: number; nMax: number; eMin: number; eMax: number; zMin: number; zMax: number };
  /** 101 posições: `celulas[c]` = índice do primeiro ponto da célula c; `celulas[100]` = n. */
  celulas: Int32Array;
  dn: Int32Array;
  de: Int32Array;
  dz: Int32Array;
}

/** Metros para dmm inteiro, metade para longe do zero. `toPrecision(15)` tira o ruído do ponto flutuante (0,5 exato). */
export function quantizar(valorM: number): number {
  const u = Math.round(Number((Math.abs(valorM) * DMM_POR_M).toPrecision(15)));
  return valorM < 0 && u !== 0 ? -u : u;
}

/** Bloco e posição dentro dele, a partir das coordenadas já em dmm. Um ponto pertence a um bloco só. */
export function chaveDoBloco(norteDmm: number, lesteDmm: number): { bn: number; be: number; dn: number; de: number } {
  const bn = Math.floor(norteDmm / LADO_BLOCO);
  const be = Math.floor(lesteDmm / LADO_BLOCO);
  return { bn, be, dn: norteDmm - bn * LADO_BLOCO, de: lesteDmm - be * LADO_BLOCO };
}

const celulaDe = (p: PontoRel) => Math.floor(p.dn / LADO_CELULA) * 10 + Math.floor(p.de / LADO_CELULA);
/** Ordem do bloco: célula, depois norte, leste, cota. A ordenação é estável: o resto segue a ordem de entrada. */
const ordem = (a: PontoRel, b: PontoRel) => celulaDe(a) - celulaDe(b) || a.dn - b.dn || a.de - b.de || a.dz - b.dz;

/** Agrupa por bloco (bn, be), ordena os pontos e parte em até 250 000 pontos. Saída ordenada por (bn, be, parte). */
export function agruparEmBlocos(pontos: readonly Ponto[]): BlocoAgrupado[] {
  const mapa = new Map<number, { bn: number; be: number; pontos: PontoRel[] }>();
  for (const p of pontos) {
    const { bn, be, dn, de } = chaveDoBloco(quantizar(p.norte), quantizar(p.leste));
    const chave = bn * (BLOCO_LIMITES.indiceMax + 1) + be;
    let g = mapa.get(chave);
    if (!g) mapa.set(chave, (g = { bn, be, pontos: [] }));
    g.pontos.push({ dn, de, dz: quantizar(p.cota) });
  }
  return [...mapa.values()]
    .sort((a, b) => a.bn - b.bn || a.be - b.be)
    .flatMap((g) => {
      g.pontos.sort(ordem);
      const partes: BlocoAgrupado[] = [];
      for (let i = 0, parte = 0; i < g.pontos.length; i += BLOCO_LIMITES.pontosPorParte, parte++) {
        partes.push({ bn: g.bn, be: g.be, parte, pontos: g.pontos.slice(i, i + BLOCO_LIMITES.pontosPorParte) });
      }
      return partes;
    });
}

/** Monta os bytes do bloco: cabeçalho de 440 bytes e depois os vetores norte, leste e cota (int32, big-endian). */
export function montarBloco(pontos: readonly PontoRel[]): Uint8Array {
  const p = [...pontos].sort(ordem);
  const n = p.length;
  const buf = new Uint8Array(BLOCO_FORMATO.cabecalhoBytes + BLOCO_FORMATO.bytesPorPonto * n);
  const v = new DataView(buf.buffer);
  buf.set(BLOCO_FORMATO.assinaturaHex.match(/../g)!.map((h) => parseInt(h, 16)));
  buf[4] = BLOCO_FORMATO.versao;
  v.setUint32(8, n);
  const caixa = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  const porCelula = new Array<number>(BLOCO_FORMATO.celulas).fill(0);
  p.forEach((q, i) => {
    const o = BLOCO_FORMATO.cabecalhoBytes;
    v.setInt32(o + 4 * i, q.dn);
    v.setInt32(o + 4 * n + 4 * i, q.de);
    v.setInt32(o + 8 * n + 4 * i, q.dz);
    caixa[0] = Math.min(caixa[0], q.dn); caixa[1] = Math.max(caixa[1], q.dn);
    caixa[2] = Math.min(caixa[2], q.de); caixa[3] = Math.max(caixa[3], q.de);
    caixa[4] = Math.min(caixa[4], q.dz); caixa[5] = Math.max(caixa[5], q.dz);
    porCelula[celulaDe(q)]++;
  });
  caixa.forEach((x, i) => v.setInt32(CAIXA_POS + 4 * i, x));
  for (let c = 0, ate = 0; c <= BLOCO_FORMATO.celulas; c++) {
    v.setUint32(CEL_POS + 4 * c, ate);
    ate += porCelula[c] ?? 0;
  }
  return buf;
}

/** Lê o bloco sem conferir nada (a conferência é do banco). */
export function lerBloco(dados: Uint8Array): BlocoLido {
  const v = new DataView(dados.buffer, dados.byteOffset, dados.byteLength);
  const n = v.getUint32(8);
  const vetor = (pos: number) => Int32Array.from({ length: n }, (_, i) => v.getInt32(pos + 4 * i));
  const o = BLOCO_FORMATO.cabecalhoBytes;
  const [nMin, nMax, eMin, eMax, zMin, zMax] = Array.from({ length: 6 }, (_, i) => v.getInt32(CAIXA_POS + 4 * i));
  return {
    n,
    caixa: { nMin, nMax, eMin, eMax, zMin, zMax },
    celulas: Int32Array.from({ length: BLOCO_FORMATO.celulas + 1 }, (_, c) => v.getUint32(CEL_POS + 4 * c)),
    dn: vetor(o),
    de: vetor(o + 4 * n),
    dz: vetor(o + 8 * n),
  };
}

export interface BlocoParaBusca {
  bn: number;
  be: number;
  dados: BlocoLido;
  /** Data do levantamento do arquivo (ISO); ausente vale como a mais antiga. */
  dt?: string | null;
  criadoEm?: string;
}

const distFora = (v: number, lo: number, hi: number) => (v < lo ? lo - v : v > hi ? v - hi : 0);
const maisRecente = (a = "", b = "") => (a < b ? 1 : a > b ? -1 : 0); // negativo = a é mais recente

/**
 * Espelho da regra de `superficie_cota_no_ponto`: o ponto medido mais próximo (distância ao quadrado em dmm, inteiro),
 * aceito até `raioM` (inclusive). Empate de distância: `dt` mais recente, depois `criadoEm` mais recente, depois a
 * posição do bloco na lista e o índice do ponto. Nada é fundido: `nNoLugar` conta os pontos a até 1 cm do escolhido
 * (ele incluso) e a cota mínima e máxima entre eles. Sem ponto no raio: `null`.
 */
export function maisProximo(blocos: readonly BlocoParaBusca[], norteM: number, lesteM: number, raioM = 5) {
  const cn = quantizar(norteM), ce = quantizar(lesteM), raio = quantizar(raioM);
  const folga = raio + 100; // 1 cm a mais: basta para achar os repetidos do ponto escolhido
  const cand: { ib: number; i: number; n: number; e: number; z: number; d2: number }[] = [];
  blocos.forEach((b, ib) => {
    const { dn, de, dz, celulas, caixa } = b.dados;
    const n0 = b.bn * LADO_BLOCO, e0 = b.be * LADO_BLOCO;
    const perto = (n1: number, n2: number, e1: number, e2: number) => distFora(cn, n1, n2) ** 2 + distFora(ce, e1, e2) ** 2 <= folga ** 2;
    if (!perto(n0 + caixa.nMin, n0 + caixa.nMax, e0 + caixa.eMin, e0 + caixa.eMax)) return;
    for (let c = 0; c < BLOCO_FORMATO.celulas; c++) {
      const cn0 = n0 + Math.floor(c / 10) * LADO_CELULA, ce0 = e0 + (c % 10) * LADO_CELULA;
      if (!perto(cn0, cn0 + LADO_CELULA - 1, ce0, ce0 + LADO_CELULA - 1)) continue;
      for (let i = celulas[c]; i < celulas[c + 1]; i++) {
        const n = n0 + dn[i], e = e0 + de[i];
        const d2 = (n - cn) ** 2 + (e - ce) ** 2;
        if (d2 <= folga ** 2) cand.push({ ib, i, n, e, z: dz[i], d2 });
      }
    }
  });
  const dentro = cand.filter((c) => c.d2 <= raio ** 2);
  if (dentro.length === 0) return null;
  const escolhido = dentro.reduce((a, b) => {
    const r = a.d2 - b.d2 || maisRecente(blocos[a.ib].dt ?? "", blocos[b.ib].dt ?? "") || maisRecente(blocos[a.ib].criadoEm, blocos[b.ib].criadoEm) || a.ib - b.ib || a.i - b.i;
    return r <= 0 ? a : b;
  });
  const iguais = cand.filter((c) => (c.n - escolhido.n) ** 2 + (c.e - escolhido.e) ** 2 <= 100 ** 2);
  return {
    norteDmm: escolhido.n,
    lesteDmm: escolhido.e,
    cotaDmm: escolhido.z,
    distanciaDmm: Math.sqrt(escolhido.d2),
    indiceBloco: escolhido.ib,
    indice: escolhido.i,
    nNoLugar: iguais.length,
    cotaMinDmm: Math.min(...iguais.map((c) => c.z)),
    cotaMaxDmm: Math.max(...iguais.map((c) => c.z)),
  };
}
