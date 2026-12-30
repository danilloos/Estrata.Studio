// Estatística da conferência do traçado do desenho contra o eixo do sistema. Cálculo puro.

export interface LinhaComparacao {
  alinhamento: string;
  estaca: number;
  /** Distância do ponto do desenho ao eixo do sistema, em metros; null se o banco não mediu. */
  distanciaM: number | null;
  aceito: boolean;
}

export interface TrechoAcima {
  alinhamento: string;
  estacaInicial: number;
  estacaFinal: number;
  comprimentoM: number;
  distanciaMaximaM: number;
}

export interface ResumoComparacao {
  quantidade: number;
  aceitos: number;
  recusados: number;
  media: number | null;
  mediana: number | null;
  maxima: number | null;
  trechos: TrechoAcima[];
}

export interface ResumoAlinhamento extends ResumoComparacao {
  alinhamento: string;
}

export interface ResultadoComparacao {
  porAlinhamento: ResumoAlinhamento[];
  total: ResumoComparacao;
}

function mediana(ordenados: number[]): number {
  const m = ordenados.length >> 1;
  return ordenados.length % 2 ? ordenados[m] : (ordenados[m - 1] + ordenados[m]) / 2;
}

function trechosAcima(linhas: LinhaComparacao[], limiteM: number): TrechoAcima[] {
  const trechos: TrechoAcima[] = [];
  let atual: TrechoAcima | null = null;
  for (const l of linhas) {
    const acima = l.distanciaM !== null && Number.isFinite(l.distanciaM) && l.distanciaM > limiteM;
    if (!acima) {
      atual = null;
      continue;
    }
    if (atual && atual.alinhamento === l.alinhamento) {
      atual.estacaFinal = l.estaca;
      atual.comprimentoM = l.estaca - atual.estacaInicial;
      atual.distanciaMaximaM = Math.max(atual.distanciaMaximaM, l.distanciaM as number);
    } else {
      atual = {
        alinhamento: l.alinhamento,
        estacaInicial: l.estaca,
        estacaFinal: l.estaca,
        comprimentoM: 0,
        distanciaMaximaM: l.distanciaM as number,
      };
      trechos.push(atual);
    }
  }
  return trechos;
}

function resumir(linhas: LinhaComparacao[], limiteM: number): ResumoComparacao {
  const dist = linhas
    .map((l) => l.distanciaM)
    .filter((d): d is number => d !== null && Number.isFinite(d))
    .sort((a, b) => a - b);
  const aceitos = linhas.filter((l) => l.aceito).length;
  return {
    quantidade: linhas.length,
    aceitos,
    recusados: linhas.length - aceitos,
    media: dist.length ? dist.reduce((s, d) => s + d, 0) / dist.length : null,
    mediana: dist.length ? mediana(dist) : null,
    maxima: dist.length ? dist[dist.length - 1] : null,
    trechos: trechosAcima(linhas, limiteM),
  };
}

/** Resumo por alinhamento (ordem de aparição) e no total. */
export function resumirComparacao(linhas: LinhaComparacao[], limiteM: number): ResultadoComparacao {
  const grupos = new Map<string, LinhaComparacao[]>();
  for (const l of linhas) {
    const g = grupos.get(l.alinhamento);
    if (g) g.push(l);
    else grupos.set(l.alinhamento, [l]);
  }
  for (const g of grupos.values()) g.sort((a, b) => a.estaca - b.estaca);
  const porAlinhamento = [...grupos].map(([alinhamento, ls]) => ({ alinhamento, ...resumir(ls, limiteM) }));
  // No total, as linhas seguem agrupadas por alinhamento e em ordem de estaca.
  const total = resumir([...grupos.values()].flat(), limiteM);
  return { porAlinhamento, total };
}

// Formato local (pt-BR, vírgula decimal, sem milhar): formatDecimal de ../format usa separador de milhar.
const dec = (v: number) => v.toFixed(3).replace(".", ",");

function campo(texto: string): string {
  return /[;"\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/** CSV pt-BR: separador `;`, vírgula decimal, cabeçalho em português, uma linha por ponto. */
export function paraCsv(linhas: LinhaComparacao[]): string {
  const saida = ["alinhamento;estaca_m;distancia_m;situacao"];
  for (const l of linhas) {
    const d = l.distanciaM !== null && Number.isFinite(l.distanciaM) ? dec(l.distanciaM) : "";
    saida.push(`${campo(l.alinhamento)};${dec(l.estaca)};${d};${l.aceito ? "aceito" : "recusado"}`);
  }
  return saida.join("\n");
}
