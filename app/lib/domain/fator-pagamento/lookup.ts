/**
 * Lookup do Fator de Pagamento — método DNIT do desvio-padrão.
 *
 * Fonte: tabelas 1 e 2 do método do desvio-padrão para Fator de Pagamento
 * (`tabelas-dnit.json`). Algoritmo validado contra um exemplo real preenchido
 * (FP final = 0.944 exato; ver `lookup.test.ts`).
 *
 * As Tabelas 1 e 2 são carregadas de `tabelas-dnit.json` (15 colunas de n × 51/26
 * linhas). O algoritmo é fixo; apenas LSE/LIE por parâmetro são dados configuráveis.
 *
 * @example
 * ```ts
 * const resultado = calcularFatorLote({
 *   parametros: [{
 *     parametro: "granulometria",
 *     n: 6,
 *     amostras: [100, 97, 84, 40, 25, 20], // valores de uma peneira
 *     LSE: 100, LIE: 92.9,
 *   }],
 * });
 * ```
 */

import tabelasRaw from "./tabelas-dnit.json";

// ===== Types =====

export type FonteAmostra = "empreiteira" | "auditoria";

export interface ParametroInput {
  /** Chave do parâmetro: granulometria | teor_betume | grau_compactacao | iri_conforto | seguranca_vrd | seguranca_hs */
  parametro: string;
  /** Limite Superior de Especificação. Se null, Ps = 100 (sem teto). */
  LSE: number | null;
  /** Limite Inferior de Especificação. Se null, Pi = 100 (sem piso). */
  LIE: number | null;
  /** Para granulometria: sub-amostras por peneira (cada peneira gera NQR individual). */
  peneiras?: Array<{
    nome: string; // ex.: "#4", "1/2\""
    valores: number[];
  }>;
  /** Para parâmetros não-granulométricos: amostras diretas. */
  valores?: number[];
  /** Sobrescreve n (default = valores.length). n pode diferir por parâmetro. */
  nForcado?: number;
  /** Filtrar por fonte. Se omitido, usa todas as amostras. */
  fonte?: FonteAmostra;
}

export interface DetalhamentoPeneira {
  nome: string;
  n: number;
  media: number;
  desvio: number;
  Qs: number | null;
  Qi: number | null;
  Ps: number;
  Pi: number;
  NQR: number;
}

export interface ResultadoParametro {
  parametro: string;
  metodo: "pav26_cbuq";
  n: number;
  media: number | null;
  desvio: number | null;
  detalhesPeneiras?: DetalhamentoPeneira[]; // para granulometria
  NQRAdotado: number;
  fatorParcial: number;
  interpolações: Array<{ tipo: "Ps" | "Pi" | "FP"; Q_ou_NQR: number; n: number; valor: number }>;
}

export interface ResultadoLote {
  fatorFinal: number;
  status: "aprovado" | "aprovado_com_restricao" | "reprovado";
  resultados: ResultadoParametro[];
  parametroLimitante: string; // qual parâmetro determinou o min
  versaoAlgoritmo: string;
}

// ===== Carregamento das tabelas =====

type Tabela1Coluna = { Q: (number | null)[]; _bucket: { n_min: number; n_max: number | null } };
type Tabela2Coluna = { NQR_minimo: number[]; _bucket: { n_min: number; n_max: number | null } };

const tabelas = tabelasRaw as unknown as {
  metadata: { norma: string; revisao: string; data: string };
  tabela1: { eixoPp: number[]; colunas: Record<string, Tabela1Coluna> };
  tabela2: { eixoFP: number[]; colunas: Record<string, Tabela2Coluna> };
  algoritmo: { passos: string[] };
};

const T1_PP = tabelas.tabela1.eixoPp;
const T1_COLS = tabelas.tabela1.colunas;
const T2_FP = tabelas.tabela2.eixoFP;
const T2_COLS = tabelas.tabela2.colunas;

// Mapeia coluna pelo valor de n (bucket lookup)
function selecionarColunaT1(n: number): Tabela1Coluna {
  for (const key of Object.keys(T1_COLS)) {
    const b = T1_COLS[key]._bucket;
    const max = b.n_max ?? Infinity;
    if (n >= b.n_min && n <= max) return T1_COLS[key];
  }
  // Fora dos limites: clamp
  if (n < 3) return T1_COLS["n_3"];
  return T1_COLS["n_201_mais"];
}

function selecionarColunaT2(n: number): Tabela2Coluna {
  for (const key of Object.keys(T2_COLS)) {
    const b = T2_COLS[key]._bucket;
    const max = b.n_max ?? Infinity;
    if (n >= b.n_min && n <= max) return T2_COLS[key];
  }
  if (n < 3) return T2_COLS["n_3"];
  return T2_COLS["n_201_mais"];
}

// ===== Estatística =====

export function media(valores: number[]): number {
  if (valores.length === 0) return NaN;
  return valores.reduce((a, b) => a + b, 0) / valores.length;
}

export function desvioAmostral(valores: number[]): number {
  if (valores.length < 2) return NaN;
  const xbar = media(valores);
  const somaQuadrados = valores.reduce((acc, x) => acc + (x - xbar) ** 2, 0);
  return Math.sqrt(somaQuadrados / (valores.length - 1));
}

// ===== Lookup Tabela 1: Q -> PS/PI =====

/**
 * Dado Q (índice de qualidade) e n, retorna PS/PI por interpolação linear
 * na coluna do bucket correspondente.
 *
 * Regras especiais:
 * - Q <= 0 → retorna 50 (PS/PI mínimo)
 * - Q >= max(Q_coluna) → retorna 100
 * - Células null na tabela (ex.: n=3 não tem Q para PS=100, 99, 97, 95) são ignoradas
 *   na busca; a interpolação usa apenas células definidas.
 */
export function lookupPp(Q: number | null, n: number): number {
  if (Q === null) return 100; // sem LSE → Ps = 100; sem LIE → Pi = 100
  if (Q <= 0) return 50;
  const col = selecionarColunaT1(n);
  // Constrói pares (PP, Q) apenas para células não-null
  const pares: Array<{ pp: number; q: number }> = [];
  for (let i = 0; i < T1_PP.length; i++) {
    const q = col.Q[i];
    if (q !== null && q !== undefined) pares.push({ pp: T1_PP[i], q });
  }
  // Caso Q acima do topo da coluna
  const qMax = pares[0]?.q;
  if (qMax !== undefined && Q >= qMax) return 100;
  // Caso Q abaixo do fundo
  const qMin = pares[pares.length - 1]?.q;
  if (qMin !== undefined && Q <= qMin) return 50;
  // Interpolação entre pares adjacentes
  for (let i = 0; i < pares.length - 1; i++) {
    const a = pares[i];
    const b = pares[i + 1];
    // Coluna ordenada PP desc; Q desc
    if (b.q <= Q && Q <= a.q) {
      if (a.q === b.q) return a.pp;
      const frac = (Q - b.q) / (a.q - b.q);
      return b.pp + frac * (a.pp - b.pp);
    }
  }
  return 50;
}

/**
 * Regra para Q negativo (footnote da Tabela 1):
 * Ps/Pi = 100 − lookupPp(|Q|, n).
 */
export function lookupPpComNegativo(Q: number | null, n: number): number {
  if (Q === null) return 100;
  if (Q < 0) return 100 - lookupPp(Math.abs(Q), n);
  return lookupPp(Q, n);
}

// ===== Lookup Tabela 2: NQR -> FP =====

/**
 * Dado NQR e n, retorna o maior FP cujo NQR_min ≤ NQR calculado.
 * Tabela 2 está ordenada FP desc (1.000 no topo, 0.900 no fundo).
 */
export function lookupFp(NQR: number | null, n: number): number {
  if (NQR === null) return 0;
  const col = selecionarColunaT2(n);
  for (let i = 0; i < T2_FP.length; i++) {
    const req = col.NQR_minimo[i];
    if (NQR >= req) return T2_FP[i];
  }
  // NQR abaixo do piso para FP=0.900 → rejeitado
  return 0;
}

// ===== Cálculo por parâmetro =====

interface CalculoPeneira {
  nome: string;
  valores: number[];
}

function calcularNqrPorPeneira(peneira: CalculoPeneira, LSE: number | null, LIE: number | null): DetalhamentoPeneira {
  const valores = peneira.valores;
  const n = valores.length;
  const xbar = media(valores);
  const s = desvioAmostral(valores);
  const Qs = LSE !== null ? (LSE - xbar) / s : null;
  const Qi = LIE !== null ? (xbar - LIE) / s : null;
  const Ps = lookupPpComNegativo(Qs, n);
  const Pi = lookupPpComNegativo(Qi, n);
  const NQR = Ps + Pi - 100;
  return { nome: peneira.nome, n, media: xbar, desvio: s, Qs, Qi, Ps, Pi, NQR };
}

function calcularParametro(input: ParametroInput): ResultadoParametro {
  const interps: ResultadoParametro["interpolações"] = [];

  if (input.parametro === "granulometria") {
    if (!input.peneiras || input.peneiras.length === 0) {
      throw new Error("Parâmetro granulometria exige array 'peneiras' com valores por peneira");
    }
    const detalhes = input.peneiras.map((p) => {
      const d = calcularNqrPorPeneira(p, input.LSE, input.LIE);
      interps.push({ tipo: "Ps", Q_ou_NQR: d.Qs ?? 0, n: d.n, valor: d.Ps });
      interps.push({ tipo: "Pi", Q_ou_NQR: d.Qi ?? 0, n: d.n, valor: d.Pi });
      return d;
    });
    // NQR adotado = média dos NQR individuais das peneiras
    const nqrAdotado = media(detalhes.map((d) => d.NQR));
    // Para lookup FP, usa n da menor peneira (assumindo n igual em todas — ou mediana)
    const nRepresentativo = detalhes[0].n;
    const fatorParcial = lookupFp(nqrAdotado, nRepresentativo);
    interps.push({ tipo: "FP", Q_ou_NQR: nqrAdotado, n: nRepresentativo, valor: fatorParcial });
    return {
      parametro: input.parametro,
      metodo: "pav26_cbuq",
      n: nRepresentativo,
      media: null,
      desvio: null,
      detalhesPeneiras: detalhes,
      NQRAdotado: nqrAdotado,
      fatorParcial,
      interpolações: interps,
    };
  }

  // Parâmetro não-granulométrico: valores diretos
  if (!input.valores || input.valores.length === 0) {
    throw new Error(`Parâmetro ${input.parametro} exige array 'valores'`);
  }
  const valores = input.valores;
  const n = input.nForcado ?? valores.length;
  const xbar = media(valores);
  const s = desvioAmostral(valores);
  const Qs = input.LSE !== null ? (input.LSE - xbar) / s : null;
  const Qi = input.LIE !== null ? (xbar - input.LIE) / s : null;
  const Ps = lookupPpComNegativo(Qs, n);
  const Pi = lookupPpComNegativo(Qi, n);
  interps.push({ tipo: "Ps", Q_ou_NQR: Qs ?? 0, n, valor: Ps });
  interps.push({ tipo: "Pi", Q_ou_NQR: Qi ?? 0, n, valor: Pi });
  const NQR = Ps + Pi - 100;
  const fatorParcial = lookupFp(NQR, n);
  interps.push({ tipo: "FP", Q_ou_NQR: NQR, n, valor: fatorParcial });
  return {
    parametro: input.parametro,
    metodo: "pav26_cbuq",
    n,
    media: xbar,
    desvio: s,
    NQRAdotado: NQR,
    fatorParcial,
    interpolações: interps,
  };
}

// ===== Cálculo do lote =====

export interface InputLote {
  parametros: ParametroInput[];
  /** Override de versão (default = metadata do JSON). */
  versaoAlgoritmoOverride?: string;
}

export function calcularFatorLote(input: InputLote): ResultadoLote {
  if (input.parametros.length === 0) {
    throw new Error("Lote sem parâmetros para calcular");
  }
  const resultados = input.parametros.map(calcularParametro);
  // FP final = min(fatorParcial) sobre todos os parâmetros
  let idxMin = 0;
  for (let i = 1; i < resultados.length; i++) {
    if (resultados[i].fatorParcial < resultados[idxMin].fatorParcial) idxMin = i;
  }
  const fatorFinal = resultados[idxMin].fatorParcial;
  let status: ResultadoLote["status"];
  if (fatorFinal < 0.9) status = "reprovado";
  else if (fatorFinal < 0.95) status = "aprovado_com_restricao";
  else status = "aprovado";
  const versao = input.versaoAlgoritmoOverride ?? `${tabelas.metadata.norma} ${tabelas.metadata.revisao} (${tabelas.metadata.data})`;
  return {
    fatorFinal,
    status,
    resultados,
    parametroLimitante: resultados[idxMin].parametro,
    versaoAlgoritmo: versao,
  };
}
