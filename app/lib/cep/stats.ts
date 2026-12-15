/**
 * Estatística pura para CEP (Controle Estatístico de Processo) — T-41.
 *
 * Funções puras (sem IO), testáveis isoladamente. A camada `series.ts` consome
 * estes helpers para combinar (media, desvio) da view SQL `vw_kpi_cep` com os
 * limites de especificação (LSE/LIE) do catálogo `PARAMETROS_FP`.
 *
 * Referência: Manual AIAG SPC (Shewhart individuals chart).
 */

// ----------------------------------------------------------------------------
// Tipos
// ----------------------------------------------------------------------------

/** Limites de especificação (specs). `null` = sem limite (unilateral). */
export interface Especificacao {
  /** Limite Superior de Especificação (Upper Spec Limit). */
  lse: number | null;
  /** Limite Inferior de Especificação (Lower Spec Limit). */
  lie: number | null;
  /** Valor-alvo (centro da faixa). null quando não aplicável. */
  target: number | null;
}

/** Limites de controle de Shewhart (3σ acima/abaixo da média). */
export interface LimitesControle {
  /** Linha central (média do processo). */
  media: number;
  /** Limite Superior de Controle (μ + 3σ). */
  ucl: number;
  /** Limite Inferior de Controle (μ − 3σ). */
  lcl: number;
  /** Desvio-padrão amostral usado. */
  sigma: number;
}

/** Resultado da avaliação de um ponto na série temporal. */
export interface PontoSerie {
  /** Valor medido. */
  valor: number;
  /** Índice temporal (0-based) na série ordenada. */
  indice: number;
  /** True quando viola alguma regra de Western Electric (Wave 1: só Rule 1). */
  foraControle: boolean;
}

/**
 * Menor número de resultados para a carta de controle: o desvio amostral divide por (n − 1),
 * então com 1 resultado não há σ e os limites de controle não existem.
 */
export const MIN_AMOSTRAS_CEP = 2;

/**
 * Abaixo deste número de resultados os limites de controle são só provisórios: o σ sai da própria série,
 * então com poucos resultados um ponto estranho infla a média e o desvio e a regra dos 3σ quase não dispara
 * (com n ≤ 10 é impossível). A regra dos 3σ fica como está (decisão do dono); a tela avisa.
 */
export const MIN_AMOSTRAS_LIMITES_FIRMES = 20;

// ----------------------------------------------------------------------------
// Índices de capacidade (Cp, Cpk)
// ----------------------------------------------------------------------------

/**
 * Cpk — capacidade real do processo (considera centralização).
 *
 *   Cpk = min( (LSE − μ) / (3σ), (μ − LIE) / (3σ) )
 *
 * Cpk ≤ Cp sempre; a diferença Cp − Cpk mede o deslocamento da média em
 * relação ao centro da faixa. Cpk ≥ 1,33 = capaz; 1,0–1,33 = marginal;
 * < 1,0 = incapaz (produz não-conformes).
 *
 * **Caso unilateral:** quando só um limite existe, Cpk = o lado disponível.
 * Ambos ausentes → null (sem spec, capacidade indefinida).
 *
 * @returns null quando σ = 0 ou ambos os limites são null.
 */
export function calcularCpk(
  media: number,
  desvio: number,
  lse: number | null,
  lie: number | null
): number | null {
  if (!isFinite(media) || !isFinite(desvio) || desvio <= 0) return null;
  if (lse === null && lie === null) return null;

  const superior = lse !== null ? (lse - media) / (3 * desvio) : Infinity;
  const inferior = lie !== null ? (media - lie) / (3 * desvio) : Infinity;
  const cpk = Math.min(superior, inferior);

  // Se um lado é Infinity (limite ausente), o outro lado é o resultado.
  // Se ambos finitos, pega o menor. Infinity só sobrevive quando unilateral.
  return isFinite(cpk) ? cpk : null;
}

// ----------------------------------------------------------------------------
// Limites de controle de Shewhart (carta individuals)
// ----------------------------------------------------------------------------

/**
 * Calcula os limites de controle 3σ para uma carta Shewhart individuals.
 *
 *   UCL = μ + 3σ
 *   LCL = μ − 3σ
 *
 * Usado para detectar pontos fora de controle (WE Rule 1: qualquer ponto
 * além de ±3σ da média). Quando σ = 0, UCL = LCL = media (sem variação —
 * nenhum ponto pode estar "fora").
 *
 * @throws se media não for finito.
 */
export function limitesControle(
  media: number,
  desvio: number
): LimitesControle {
  if (!isFinite(media)) {
    throw new Error(
      `[cep.limitesControle] media não-finita: ${media} — dados inválidos`
    );
  }
  const sigma = isFinite(desvio) && desvio > 0 ? desvio : 0;
  return {
    media,
    ucl: media + 3 * sigma,
    lcl: media - 3 * sigma,
    sigma,
  };
}

// ----------------------------------------------------------------------------
// Detecção de pontos fora de controle (Western Electric Rule 1)
// ----------------------------------------------------------------------------

/**
 * Marca pontos que violam a Western Electric Rule 1: qualquer ponto além de
 * ±3σ (fora dos limites de controle UCL/LCL).
 *
 * Wave 1 implementa apenas Rule 1 (a mais comum, ~2,7‰ em processo estável).
 * Regras 2-8 (runs, tendências, zone rules) ficam deferidas.
 *
 * @param valores série ordenada cronologicamente (não vazia).
 * @param ucl limite superior de controle.
 * @param lcl limite inferior de controle.
 * @returns array de PontoSerie com `foraControle` marcado.
 */
export function detectarPontosFora(
  valores: number[],
  ucl: number,
  lcl: number
): PontoSerie[] {
  return valores.map((valor, indice) => ({
    valor,
    indice,
    foraControle: valor > ucl || valor < lcl,
  }));
}

// ----------------------------------------------------------------------------
// Status qualitativo de Cpk (cores no dashboard)
// ----------------------------------------------------------------------------

export type CpkStatus = "capaz" | "marginal" | "incapaz";

/**
 * Classifica o Cpk em 3 faixas para coloração semântica no dashboard:
 *   - "capaz"    (verde)   Cpk ≥ 1,33
 *   - "marginal" (amarelo) 1,0 ≤ Cpk < 1,33
 *   - "incapaz"  (vermelho) Cpk < 1,0
 *
 * null Cpk (dados insuficientes) → "incapaz" como fallback conservador
 * (a UI trata null separadamente antes de chamar esta função).
 */
export function classificarCpk(cpk: number | null): CpkStatus {
  if (cpk === null) return "incapaz";
  if (cpk >= 1.33) return "capaz";
  if (cpk >= 1.0) return "marginal";
  return "incapaz";
}
