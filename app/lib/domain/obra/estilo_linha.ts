/**
 * Traçado da obra no mapa por tipo (T-281, desenho §5.6). Funções puras.
 *
 * A linha de uma faixa sempre aponta para o km crescente. `lado` é o fator de
 * deslocamento no mapa (`line-offset`): positivo = direita de quem anda no
 * sentido da linha, negativo = esquerda, 0 = no eixo. O mapa multiplica o fator
 * por pixels conforme o zoom.
 */

export type Linha = readonly (readonly [number, number])[];
/** 1 = direita da linha, -1 = esquerda, 0 = desconhecido/ambíguo, "ambos" = as duas pistas. */
export type LadoSentido = 1 | -1 | 0 | "ambos";
export type LadoPistaNova = "direito" | "esquerdo";

export interface EstiloFaixa {
  lado: number;
  largura: number;
  tracejada: boolean;
  /** false = o lado não foi informado/não se deduz: a legenda mostra "lado não informado". */
  ladoInformado: boolean;
}

/** Largura de hoje (obra no eixo). */
export const LARGURA_PADRAO = 5;
export const LARGURA_DUPLICACAO = 3;
export const LARGURA_FAIXA_ADICIONAL = 4;
export const LARGURA_VIAS_MARGINAIS = 2.5;
export const FATOR_DUPLICACAO = 1;
export const FATOR_FAIXA_ADICIONAL = 1;
export const FATOR_VIAS_MARGINAIS = 1.8;
/** Duplicação sem lado informado: as duas pistas centradas, ainda visivelmente duplas (0,5 → 0,75 na T-282: abaixo do zoom 15 as duas linhas se fundiam). */
export const FATOR_DUPLICACAO_SEM_LADO = 0.75;
/**
 * Norte/Sul só vale se a linha é predominantemente norte-sul: ambígua quando
 * |Δlat| < LIMIAR · |Δlng·cos(lat)|. Leste/Oeste usa a razão inversa. Ajustar no passe visual.
 */
export const LIMIAR_AMBIGUIDADE = 0.3;

const NO_EIXO = (largura: number): EstiloFaixa => ({ lado: 0, largura, tracejada: false, ladoInformado: true });

function normalizar(sentido: string | null | undefined): string {
  return (sentido ?? "").trim().toLowerCase()
    .normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

/** Deslocamento (Δx leste, Δy norte) do primeiro ao último ponto, em graus corrigidos por cos(lat). */
function deslocamento(linha: Linha | null): { dx: number; dy: number } | null {
  if (!linha || linha.length < 2) return null;
  const [x0, y0] = linha[0];
  const [x1, y1] = linha[linha.length - 1];
  const cos = Math.cos(((y0 + y1) / 2) * (Math.PI / 180));
  const dx = (x1 - x0) * cos;
  const dy = y1 - y0;
  return dx === 0 && dy === 0 ? null : { dx, dy };
}

/**
 * Lado da pista que atende o `sentido` em relação à linha (km crescente).
 * "Norte" = a pista que VIAJA para o norte: no Brasil o trânsito segue pela
 * direita, então é a direita de quem anda para o norte. Se a linha aponta
 * para o norte, é a direita da linha (+1); se aponta para o sul, a esquerda (-1).
 */
export function ladoDoSentido(sentido: string | null | undefined, linha: Linha | null): LadoSentido {
  const s = normalizar(sentido);
  if (s === "crescente") return 1;
  if (s === "decrescente") return -1;
  if (s === "ambos") return "ambos";
  const rumo = s === "norte" || s === "sul" ? "ns" : s === "leste" || s === "oeste" ? "lo" : null;
  if (!rumo) return 0;
  const d = deslocamento(linha);
  if (!d) return 0;
  if (rumo === "ns") {
    if (Math.abs(d.dy) < LIMIAR_AMBIGUIDADE * Math.abs(d.dx)) return 0;
    const linhaParaNorte = d.dy > 0;
    return (s === "norte") === linhaParaNorte ? 1 : -1;
  }
  if (Math.abs(d.dx) < LIMIAR_AMBIGUIDADE * Math.abs(d.dy)) return 0;
  const linhaParaLeste = d.dx > 0;
  return (s === "leste") === linhaParaLeste ? 1 : -1;
}

/** Estilos (1 ou 2 linhas) de uma faixa conforme o tipo. Tipos sem desenho especial: 1 linha no eixo. */
export function estiloDaFaixa(
  tipoChave: string | null,
  sentido: string | null | undefined,
  linha: Linha | null,
  ladoPistaNova: LadoPistaNova | null,
): EstiloFaixa[] {
  if (tipoChave === "duplicacao") {
    const l = LARGURA_DUPLICACAO;
    if (ladoPistaNova === null) {
      return [
        { lado: -FATOR_DUPLICACAO_SEM_LADO, largura: l, tracejada: false, ladoInformado: false },
        { lado: FATOR_DUPLICACAO_SEM_LADO, largura: l, tracejada: true, ladoInformado: false },
      ];
    }
    const nova = ladoPistaNova === "direito" ? FATOR_DUPLICACAO : -FATOR_DUPLICACAO;
    return [
      { lado: -nova, largura: l, tracejada: false, ladoInformado: true },
      { lado: nova, largura: l, tracejada: true, ladoInformado: true },
    ];
  }
  if (tipoChave === "faixa_adicional" || tipoChave === "vias_marginais") {
    const marginal = tipoChave === "vias_marginais";
    const largura = marginal ? LARGURA_VIAS_MARGINAIS : LARGURA_FAIXA_ADICIONAL;
    const fator = marginal ? FATOR_VIAS_MARGINAIS : FATOR_FAIXA_ADICIONAL;
    const lado = ladoDoSentido(sentido, linha);
    if (lado === "ambos" && marginal) {
      return [
        { lado: -fator, largura, tracejada: false, ladoInformado: true },
        { lado: fator, largura, tracejada: false, ladoInformado: true },
      ];
    }
    if (lado === 1 || lado === -1) return [{ lado: lado * fator, largura, tracejada: false, ladoInformado: true }];
    return [{ lado: 0, largura, tracejada: false, ladoInformado: false }];
  }
  return [NO_EIXO(LARGURA_PADRAO)];
}
