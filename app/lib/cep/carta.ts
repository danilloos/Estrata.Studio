/**
 * Parte pura da carta de controle (CEP): domínio do eixo vertical, linhas de referência, posição dos
 * rótulos, situação de cada ponto e descrição em texto. Sem IO e sem React: testável em tabela.
 *
 * Não calcula estatística: média, desvio e limites de controle vêm de `stats.ts`/`series.ts`.
 */
import { formatDate, formatDecimal, hojeLocal } from "@/lib/domain/format";

// ----------------------------------------------------------------------------
// Eixo vertical
// ----------------------------------------------------------------------------

export interface DominioEixo {
  min: number;
  max: number;
  /** Marcas redondas, crescentes, todas dentro de [min, max]. */
  ticks: number[];
  /** Casas decimais para as marcas e os rótulos, conforme a amplitude do eixo. */
  casas: number;
}

/** Folga visual acima e abaixo do que precisa aparecer. */
const FOLGA = 0.08;

function passoRedondo(bruto: number): number {
  const grandeza = 10 ** Math.floor(Math.log10(bruto));
  const n = bruto / grandeza;
  const f = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return f * grandeza;
}

/**
 * Eixo vertical que SEMPRE contém todos os pontos e todas as linhas de referência (limites de
 * especificação e de controle, média, alvo), com folga. Valor absurdo isolado fica no eixo:
 * a carta nunca esconde dado (quem avisa é `valoresDistantes`).
 * Não finito (NaN, Infinity) e nulo são ignorados.
 */
export function dominioEixoY(
  valores: readonly number[],
  referencias: readonly (number | null | undefined)[]
): DominioEixo {
  const todos = [...valores, ...referencias].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v)
  );
  let lo = 0;
  let hi = 1;
  if (todos.length > 0) {
    lo = Math.min(...todos);
    hi = Math.max(...todos);
    const amplitude = hi - lo;
    const folga = amplitude > 0 ? amplitude * FOLGA : Math.abs(lo) > 0 ? Math.abs(lo) * 0.02 : 0.5;
    lo -= folga;
    hi += folga;
  }
  const passo = passoRedondo((hi - lo) / 4);
  const min = Math.floor(lo / passo) * passo;
  const max = Math.ceil(hi / passo) * passo;
  const n = Math.round((max - min) / passo);
  const ticks = Array.from({ length: n + 1 }, (_, i) => Number((min + i * passo).toFixed(10)));
  const amp = max - min;
  const casas = amp < 0.1 ? 4 : amp < 1 ? 3 : 2;
  return { min: Number(min.toFixed(10)), max: Number(max.toFixed(10)), ticks, casas };
}

// ----------------------------------------------------------------------------
// Valor muito distante dos demais
// ----------------------------------------------------------------------------

/** Quantos desvios robustos (MAD) da mediana contam como "muito distante". */
const LIMITE_DISTANTE = 8;

/**
 * Índices dos valores muito distantes dos demais (mediana e desvio absoluto mediano: um valor
 * absurdo não infla a própria régua, ao contrário do σ). Só aponta; quem decide mostrar ou esconder
 * é a tela, e a decisão é mostrar. Série curta (< 3) ou sem dispersão: ninguém.
 */
export function valoresDistantes(valores: readonly number[]): number[] {
  if (valores.length < 3) return [];
  const mediana = (xs: number[]) => {
    const o = [...xs].sort((a, b) => a - b);
    const m = o.length >> 1;
    return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
  };
  const med = mediana([...valores]);
  const escala = 1.4826 * mediana(valores.map((v) => Math.abs(v - med)));
  if (!(escala > 0)) return [];
  const idx: number[] = [];
  valores.forEach((v, i) => {
    if (Math.abs(v - med) / escala > LIMITE_DISTANTE) idx.push(i);
  });
  return idx;
}

// ----------------------------------------------------------------------------
// Situação do ponto
// ----------------------------------------------------------------------------

export type SituacaoPonto = "dentro" | "fora_controle" | "fora_especificacao" | "fora_ambos";

/** Fora da especificação (limites do catálogo/dosagem) e/ou fora dos limites de controle (±3σ). No limite exato: dentro. */
export function situacaoPonto(
  valor: number,
  spec: { lse: number | null; lie: number | null },
  ucl: number,
  lcl: number
): SituacaoPonto {
  const foraEsp = (spec.lse !== null && valor > spec.lse) || (spec.lie !== null && valor < spec.lie);
  const foraCtl = valor > ucl || valor < lcl;
  if (foraEsp && foraCtl) return "fora_ambos";
  if (foraEsp) return "fora_especificacao";
  if (foraCtl) return "fora_controle";
  return "dentro";
}

// ----------------------------------------------------------------------------
// Linhas de referência
// ----------------------------------------------------------------------------

export interface LinhaReferencia {
  chave: "lse" | "lie" | "ucl" | "lcl" | "media" | "alvo";
  /** Rótulo no gráfico (tela larga). */
  rotulo: string;
  /** Rótulo no gráfico em tela estreita (o resto vai para a legenda). */
  curto: string;
  /** Texto por extenso da legenda. */
  descricao: string;
  valor: number;
  /** Contínua, tracejada, pontilhada ou traço-ponto: a legenda não depende só da cor. */
  estilo: "continua" | "tracejada" | "pontilhada" | "traco_ponto";
}

/** Linhas que existem, na ordem nominal de cima para baixo. Limite nulo (unilateral) não vira linha. */
export function linhasReferencia(d: {
  spec: { lse: number | null; lie: number | null; target: number | null };
  media: number;
  ucl: number;
  lcl: number;
}): LinhaReferencia[] {
  const linhas: LinhaReferencia[] = [
    { chave: "ucl", rotulo: "Controle superior (UCL)", curto: "UCL", descricao: "Limite superior de controle (UCL = média + 3σ)", valor: d.ucl, estilo: "tracejada" },
  ];
  if (d.spec.lse !== null)
    linhas.push({ chave: "lse", rotulo: "Limite superior", curto: "Lim. sup.", descricao: "Limite superior de especificação", valor: d.spec.lse, estilo: "continua" });
  linhas.push({ chave: "media", rotulo: "Média", curto: "Média", descricao: "Média dos resultados (μ)", valor: d.media, estilo: "pontilhada" });
  // O alvo sempre existe quando há alvo (a legenda precisa dele); se for igual à média, `fundirLinhas` junta os rótulos.
  if (d.spec.target !== null)
    linhas.push({ chave: "alvo", rotulo: "Alvo", curto: "Alvo", descricao: "Valor alvo", valor: d.spec.target, estilo: "traco_ponto" });
  if (d.spec.lie !== null)
    linhas.push({ chave: "lie", rotulo: "Limite inferior", curto: "Lim. inf.", descricao: "Limite inferior de especificação", valor: d.spec.lie, estilo: "continua" });
  linhas.push({ chave: "lcl", rotulo: "Controle inferior (LCL)", curto: "LCL", descricao: "Limite inferior de controle (LCL = média − 3σ)", valor: d.lcl, estilo: "tracejada" });
  return linhas;
}

/**
 * Afasta posições verticais (em pixels) até haver `gap` entre vizinhas, sem sair de [min, max].
 * Devolve na mesma ordem da entrada. Serve para os rótulos das linhas não se sobreporem.
 */
export function afastarRotulos(
  posicoes: readonly number[],
  gap: number,
  min: number,
  max: number
): number[] {
  const ordem = posicoes.map((p, i) => i).sort((a, b) => posicoes[a] - posicoes[b] || a - b);
  // Blocos de rótulos encostados: dentro do bloco as posições são início + k·gap; o início é a média dos
  // desejados deslocados (mínimo de deslocamento quadrático), preso a [min, max − (m−1)·gap]. Se o bloco
  // alcança o anterior, os dois viram um só.
  const blocos: { itens: number[]; inicio: number }[] = [];
  const iniciar = (itens: number[]) => {
    const m = itens.length;
    const media = itens.reduce((s, i, k) => s + posicoes[i] - k * gap, 0) / m;
    return Math.min(Math.max(media, min), Math.max(min, max - (m - 1) * gap));
  };
  for (const i of ordem) {
    let atual = { itens: [i], inicio: iniciar([i]) };
    let anterior = blocos[blocos.length - 1];
    while (anterior && anterior.inicio + (anterior.itens.length - 1) * gap + gap > atual.inicio) {
      blocos.pop();
      const itens = [...anterior.itens, ...atual.itens];
      atual = { itens, inicio: iniciar(itens) };
      anterior = blocos[blocos.length - 1];
    }
    blocos.push(atual);
  }
  const saida = [...posicoes];
  for (const b of blocos) b.itens.forEach((i, k) => (saida[i] = b.inicio + k * gap));
  return saida;
}

/** Altura medida, em pixels, do texto SVG de 11 px (getBoundingClientRect no Chromium). */
export const ALTURA_ROTULO = 14;
/** Espaço livre entre duas caixas de rótulo. */
export const FOLGA_ROTULO = 2;

/**
 * Centro vertical de cada rótulo, sem interseção de caixa. Regra: cada caixa (`altura`) fica dentro da
 * `faixa` útil e a pelo menos `folga` da vizinha, mantendo a ordem das posições desejadas (empate: ordem
 * de entrada); o mais perto possível do desejado. Se não cabem todos na faixa, cedem os de MENOR
 * prioridade (a posição vira `null`: o rótulo some do gráfico e fica só na legenda), nunca sobrepõem.
 */
export function posicionarRotulos(
  desejadas: readonly number[],
  altura: number,
  faixa: { min: number; max: number },
  folga: number = FOLGA_ROTULO,
  prioridades?: readonly number[]
): (number | null)[] {
  const passo = altura + folga;
  const capacidade = Math.max(0, Math.floor((faixa.max - faixa.min + folga) / passo));
  const manter = new Set(
    desejadas
      .map((_, i) => i)
      .sort((a, b) => (prioridades?.[b] ?? 0) - (prioridades?.[a] ?? 0) || a - b)
      .slice(0, capacidade)
  );
  const idx = desejadas.map((_, i) => i).filter((i) => manter.has(i));
  const afastadas = afastarRotulos(
    idx.map((i) => desejadas[i]),
    passo,
    faixa.min + altura / 2,
    faixa.max - altura / 2
  );
  const saida: (number | null)[] = desejadas.map(() => null);
  idx.forEach((i, k) => (saida[i] = afastadas[k]));
  return saida;
}

export interface GrupoLinha {
  /** Linhas de mesmo valor, na ordem nominal. */
  linhas: LinhaReferencia[];
  valor: number;
  rotulo: string;
  curto: string;
}

const nomes = (partes: string[]) =>
  partes.length < 2 ? partes.join("") : `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;

/**
 * Linhas de MESMO valor viram um rótulo só ("Média e Alvo"; "UCL, Média e LCL" quando σ = 0).
 * Com 3 ou mais, usa os nomes curtos para o rótulo não ficar enorme.
 */
export function fundirLinhas(linhas: readonly LinhaReferencia[]): GrupoLinha[] {
  const grupos: GrupoLinha[] = [];
  for (const l of linhas) {
    const g = grupos.find((x) => Math.abs(x.valor - l.valor) < 1e-9);
    if (g) g.linhas.push(l);
    else grupos.push({ linhas: [l], valor: l.valor, rotulo: l.rotulo, curto: l.curto });
  }
  for (const g of grupos) {
    if (g.linhas.length > 1) {
      g.curto = nomes(g.linhas.map((l) => l.curto));
      g.rotulo = g.linhas.length === 2 ? nomes(g.linhas.map((l) => l.rotulo)) : g.curto;
    }
  }
  return grupos;
}

// ----------------------------------------------------------------------------
// Texto
// ----------------------------------------------------------------------------

/** "99,25%" ou "1,0 mm": vírgula decimal e unidade. */
export function comUnidade(valor: number, casas: number, unidade: string): string {
  const n = formatDecimal(valor, casas);
  if (!unidade) return n;
  return unidade === "%" ? `${n}%` : `${n} ${unidade}`;
}

/**
 * Data para exibir no fuso da instalação (o dia no Brasil, não o dia em UTC). Aceita texto da API de
 * dados ou `Date` da conexão do dono; data pura (aaaa-mm-dd) fica como está; ilegível vira traço.
 */
export function dataLocalExibicao(v: string | Date | null | undefined): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDate(v) ?? "—";
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return formatDate(hojeLocal(d)) ?? "—";
}

/** Resumo para leitor de tela: quantidade, faixa de valores e quantos pontos ficam fora. */
export function descreverCarta(a: {
  rotuloParametro: string;
  unidade: string;
  valores: readonly number[];
  foraControle: number;
  foraEspecificacao: number;
  distantes: number;
  casas: number;
  /** Aviso de poucos resultados (limites provisórios), repetido para leitor de tela. */
  aviso?: string;
}): string {
  const n = a.valores.length;
  const partes = [`Carta de controle de ${a.rotuloParametro}: ${n} ${n === 1 ? "resultado" : "resultados"}`];
  if (n > 0) {
    const lo = comUnidade(Math.min(...a.valores), a.casas, a.unidade);
    const hi = comUnidade(Math.max(...a.valores), a.casas, a.unidade);
    partes[0] += `, de ${lo} a ${hi}.`;
  } else {
    partes[0] += ".";
  }
  const fora: string[] = [];
  if (a.foraEspecificacao > 0) fora.push(`${a.foraEspecificacao} fora da especificação`);
  if (a.foraControle > 0) fora.push(`${a.foraControle} fora dos limites de controle`);
  partes.push(fora.length > 0 ? `Situação: ${fora.join(", ")}.` : "Situação: todos dentro dos limites.");
  if (a.distantes > 0)
    partes.push(
      `Atenção: ${a.distantes} ${a.distantes === 1 ? "valor muito distante dos demais" : "valores muito distantes dos demais"}, mantido${a.distantes === 1 ? "" : "s"} no gráfico.`
    );
  if (a.aviso) partes.push(a.aviso);
  return partes.join(" ");
}
