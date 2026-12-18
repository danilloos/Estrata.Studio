// Superfície do terreno (TIN): cota num ponto por interpolação no plano do triângulo que o contém.
// Cálculo puro (sem I/O). A leitura do arquivo da superfície fica fora de `lib/domain/`.

/** Triângulo é guardado como 9 números seguidos: n1 e1 z1 n2 e2 z2 n3 e3 z3 (metros, Norte/Leste/cota). */
export interface IndiceSuperficie {
  /** Triângulos aceitos (os degenerados ficam de fora). */
  quantidade: number;
  /** Triângulos descartados: área nula, vértices repetidos ou alinhados, ou número inválido. */
  degenerados: number;
  /** @internal */ tri: Float64Array;
  /** @internal */ celulaM: number;
  /** @internal */ n0: number;
  /** @internal */ e0: number;
  /** @internal */ nLin: number;
  /** @internal */ grade: Map<number, number[]>;
  /** @internal triângulos grandes demais para a grade; testados um a um. */
  grandes: number[];
}

/** Dobro da área mínima (m²) para o triângulo valer. */
const AREA2_MIN = 1e-9;
/** Folga da pertinência: ponto na aresta ou no vértice conta como dentro. */
const EPS = 1e-9;
/** Triângulo que cobriria mais células que isto vai para a lista `grandes`. */
const CELULAS_MAX = 4096;

export function construirIndice(triangulos: ArrayLike<number>, celulaM = 50): IndiceSuperficie {
  const total = Math.floor(triangulos.length / 9);
  // Marca os triângulos bons (1 byte cada) em vez de listar os índices: com milhões de triângulos a lista custava memória à toa.
  const bom = new Uint8Array(total);
  let nBons = 0;
  let degenerados = 0;
  let nMin = Infinity;
  let eMin = Infinity;
  for (let k = 0; k < total; k++) {
    const b = k * 9;
    let ok = true;
    for (let j = 0; j < 9; j++) if (!Number.isFinite(triangulos[b + j])) ok = false;
    if (ok) {
      const d = (triangulos[b + 3] - triangulos[b]) * (triangulos[b + 7] - triangulos[b + 1]) -
        (triangulos[b + 4] - triangulos[b + 1]) * (triangulos[b + 6] - triangulos[b]);
      if (Math.abs(d) < AREA2_MIN) ok = false;
    }
    if (!ok) {
      degenerados++;
      continue;
    }
    bom[k] = 1;
    nBons++;
    for (let v = 0; v < 3; v++) {
      nMin = Math.min(nMin, triangulos[b + v * 3]);
      eMin = Math.min(eMin, triangulos[b + v * 3 + 1]);
    }
  }
  let tri: Float64Array;
  if (nBons === total && triangulos instanceof Float64Array && triangulos.length === total * 9) {
    // Nada a descartar: o índice usa o próprio vetor, sem cópia (quem chama não deve alterá-lo depois).
    tri = triangulos;
  } else {
    tri = new Float64Array(nBons * 9);
    let i = 0;
    for (let k = 0; k < total; k++) {
      if (!bom[k]) continue;
      for (let j = 0; j < 9; j++) tri[i * 9 + j] = triangulos[k * 9 + j];
      i++;
    }
  }

  const idx: IndiceSuperficie = {
    quantidade: nBons,
    degenerados,
    tri,
    celulaM,
    n0: Number.isFinite(nMin) ? nMin : 0,
    e0: Number.isFinite(eMin) ? eMin : 0,
    nLin: 0,
    grade: new Map(),
    grandes: [],
  };
  // Número de linhas da grade: maior índice de linha + 1.
  let maxLin = 0;
  for (let i = 0; i < nBons; i++) {
    for (let v = 0; v < 3; v++) maxLin = Math.max(maxLin, Math.floor((tri[i * 9 + v * 3] - idx.n0) / celulaM));
  }
  idx.nLin = maxLin + 2;

  for (let i = 0; i < nBons; i++) {
    const b = i * 9;
    const nA = Math.min(tri[b], tri[b + 3], tri[b + 6]);
    const nB = Math.max(tri[b], tri[b + 3], tri[b + 6]);
    const eA = Math.min(tri[b + 1], tri[b + 4], tri[b + 7]);
    const eB = Math.max(tri[b + 1], tri[b + 4], tri[b + 7]);
    const l0 = Math.floor((nA - idx.n0) / celulaM);
    const l1 = Math.floor((nB - idx.n0) / celulaM);
    const c0 = Math.floor((eA - idx.e0) / celulaM);
    const c1 = Math.floor((eB - idx.e0) / celulaM);
    if ((l1 - l0 + 1) * (c1 - c0 + 1) > CELULAS_MAX) {
      idx.grandes.push(i);
      continue;
    }
    for (let c = c0; c <= c1; c++) {
      for (let l = l0; l <= l1; l++) {
        const chave = c * idx.nLin + l;
        const lista = idx.grade.get(chave);
        if (lista) lista.push(i);
        else idx.grade.set(chave, [i]);
      }
    }
  }
  return idx;
}

/** Cota no triângulo `i`, ou null se o ponto não está nele. */
function cotaNoTriangulo(tri: Float64Array, i: number, n: number, e: number): number | null {
  const b = i * 9;
  const n1 = tri[b], e1 = tri[b + 1], z1 = tri[b + 2];
  const n2 = tri[b + 3], e2 = tri[b + 4], z2 = tri[b + 5];
  const n3 = tri[b + 6], e3 = tri[b + 7], z3 = tri[b + 8];
  // Coordenadas baricêntricas relativas ao vértice 1 (evita perder precisão com UTM grande).
  const den = (n2 - n1) * (e3 - e1) - (n3 - n1) * (e2 - e1);
  const dn = n - n1;
  const de = e - e1;
  const l2 = (dn * (e3 - e1) - (n3 - n1) * de) / den;
  const l3 = ((n2 - n1) * de - dn * (e2 - e1)) / den;
  const l1 = 1 - l2 - l3;
  if (l1 < -EPS || l2 < -EPS || l3 < -EPS) return null;
  return l1 * z1 + l2 * z2 + l3 * z3;
}

/** Cota da superfície em (n, e): interpolação no plano do triângulo que contém o ponto; null fora da superfície. */
export function cotaNoPonto(indice: IndiceSuperficie, n: number, e: number): number | null {
  if (indice.quantidade === 0 || !Number.isFinite(n) || !Number.isFinite(e)) return null;
  const l = Math.floor((n - indice.n0) / indice.celulaM);
  const c = Math.floor((e - indice.e0) / indice.celulaM);
  const lista = l >= 0 && c >= 0 ? indice.grade.get(c * indice.nLin + l) : undefined;
  if (lista) {
    for (const i of lista) {
      const z = cotaNoTriangulo(indice.tri, i, n, e);
      if (z !== null) return z;
    }
  }
  for (const i of indice.grandes) {
    const z = cotaNoTriangulo(indice.tri, i, n, e);
    if (z !== null) return z;
  }
  return null;
}
