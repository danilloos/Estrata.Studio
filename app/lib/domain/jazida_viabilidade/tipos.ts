import type {
  ContextoAplicabilidade,
  JazidaItemKey,
  StatusEvidencia,
} from "../jazida_catalogo/matriz";
import type {
  AcaoRecomendada,
  ConclusaoViabilidade,
  Confianca,
  StatusTecnico,
} from "../jazida_catalogo/nota";
import type { UsoIndicado } from "../jazida_catalogo/requisitos_uso";

/**
 * T-120 — tipos de entrada/saída do motor de viabilidade.
 *
 * O motor é puro: recebe evidências + contexto e devolve a análise
 * completa (`jazida_analise` da mig 0063). Define os formatos jsonb
 * `nota_detalhe` e `sugestao_automatica` (SPECS §Jazidas §6 — "os formatos
 * jsonb são definidos quando o T-120 for implementado").
 *
 * Regra de ouro (Estrata + IN): silêncio documental = NAO_AVALIADO, nunca
 * OK — itens ausentes de `evidencias` são tratados como `nao_avaliado`
 * pelo motor, e `nao_avaliado`/`nao_aplicavel` ficam FORA da média
 * ponderada (renormalização), com teto de conferência impedindo subida de
 * faixa enquanto houver item OBRIGATÓRIO não avaliado.
 */

// ----------------------------------------------------------------------------
// Entrada
// ----------------------------------------------------------------------------

/** Uma evidência da matriz por jazida (`jazida_evidencia`). */
export interface EvidenciaEntrada {
  readonly itemKey: JazidaItemKey;
  readonly status: StatusEvidencia;
}

/**
 * Contexto da jazida além da matriz: etapa/origem/usos (herdados de
 * `ContextoAplicabilidade`) + condições técnicas que os itens da matriz
 * não capturam (flags derivadas do laudo/NC e valores de ensaio).
 */
export interface ContextoJazida extends ContextoAplicabilidade {
  /** CBR médio da jazida (%) — alimenta teto de heterogeneidade e uso indicado. */
  readonly cbrMedioPct?: number;
  /** CBR mínimo da jazida (%) — teto de heterogeneidade. */
  readonly cbrMinimoPct?: number;
  /** Matéria orgânica ou impurezas detectadas (teto IN `mo_ou_impurezas`). */
  readonly materiaOrganicaOuImpurezas?: boolean;
  /** MR/Poisson não localizados (teto IN `sem_modulo_resiliencia`; item fora da matriz de 31). */
  readonly moduloResilienciaAusente?: boolean;
  /** Revisões conflitantes/contraditórias entre etapas (tetos IN + Estrata). */
  readonly revisoesConflitantes?: boolean;
  /** Restrição ambiental impeditiva (penalização Estrata, notaMax 1.0). */
  readonly restricaoAmbientalImpeditiva?: boolean;
  /** Ensaios incompatíveis entre si (penalização Estrata, notaMax 1.0). */
  readonly ensaiosIncompativeis?: boolean;
  /** Solo-brita LL ≥ 40 / IP ≥ 18 sem correção (teto IN). */
  readonly soloBritaLlIpSemCorrecao?: boolean;
  /** Solo-brita sem dosagem de mistura (teto IN). */
  readonly soloBritaSemDosagem?: boolean;
  /** Desempenho ruim comprovado por ensaio (habilita não apta abaixo de 2,0). */
  readonly desempenhoRuimComprovado?: boolean;
}

export interface EntradaViabilidade {
  readonly contexto: ContextoJazida;
  readonly evidencias: readonly EvidenciaEntrada[];
}

/** Status dos itens resolvidos (itens ausentes = silêncio `nao_avaliado`). */
export type StatusMap = ReadonlyMap<JazidaItemKey, StatusEvidencia>;

// ----------------------------------------------------------------------------
// Saída — jsonb `nota_detalhe` (snake_case = como persiste no banco)
// ----------------------------------------------------------------------------

export interface ItemDetalhe {
  readonly item_key: JazidaItemKey;
  readonly status: StatusEvidencia;
}

export interface AtributoDetalhe {
  readonly key: string;
  readonly label: string;
  /** Peso original da IN (soma 1,00 sobre os 7). */
  readonly peso: number;
  /** Peso renormalizado sobre os atributos COM itens avaliados; 0 se sem dados. */
  readonly peso_renormalizado: number;
  /** Score 0–5; `null` quando nenhum item do atributo foi avaliado. */
  readonly score: number | null;
  readonly itens: readonly ItemDetalhe[];
}

export interface TetoAplicado {
  readonly key: string;
  readonly label: string;
  readonly nota_max: number;
}

export interface HeterogeneidadeDetalhe {
  readonly cbr_medio_pct: number;
  readonly cbr_minimo_pct: number;
  readonly nota_antes: number;
  readonly nota_depois: number;
  readonly aplicado: boolean;
}

export interface ConferenciaDetalhe {
  readonly obrigatorios_nao_avaliados: readonly JazidaItemKey[];
  /** Nota máxima com OBRIGATÓRIO não avaliado (topo de "potencial em estudo"). */
  readonly cap: number;
  readonly aplicado: boolean;
}

/** Conteúdo da coluna `jazida_analise.nota_detalhe` (jsonb). */
export interface NotaDetalhe {
  /** Média ponderada renormalizada, ANTES dos tetos. */
  readonly media_ponderada: number;
  readonly atributos: readonly AtributoDetalhe[];
  /** Todos os tetos/penalizações que incidiram. */
  readonly tetos_aplicados: readonly TetoAplicado[];
  /** O teto de menor notaMax (limitante) — `null` se nenhum incidiu. */
  readonly teto_limitante: TetoAplicado | null;
  readonly heterogeneidade: HeterogeneidadeDetalhe | null;
  readonly conferencia: ConferenciaDetalhe;
  readonly nota_final: number;
}

// ----------------------------------------------------------------------------
// Saída — jsonb `sugestao_automatica`
// ----------------------------------------------------------------------------

/** Conteúdo da coluna `jazida_analise.sugestao_automatica` (jsonb).
 *  O motor grava; humano valida (`validado_por`/`validado_em`). */
export interface SugestaoAutomatica {
  readonly parecer_sugerido: string;
  readonly conclusao_sugerida: ConclusaoViabilidade;
  readonly acao_recomendada: AcaoRecomendada;
  readonly uso_indicado: UsoIndicado;
  readonly confianca: Confianca;
  /** Labels dos itens OBRIGATÓRIOS ausentes/conflitantes/não avaliados. */
  readonly lacunas_prioritarias: readonly string[];
}

// ----------------------------------------------------------------------------
// Saída — análise completa (colunas de `jazida_analise`)
// ----------------------------------------------------------------------------

export interface ResultadoViabilidade {
  /** 0,0–5,0 com 1 casa (`nota numeric(2,1)`). */
  readonly nota: number;
  readonly statusTecnico: StatusTecnico;
  readonly conclusao: ConclusaoViabilidade;
  readonly confianca: Confianca;
  readonly usoIndicado: UsoIndicado;
  readonly insRef: readonly string[];
  readonly acaoRecomendada: AcaoRecomendada;
  readonly notaDetalhe: NotaDetalhe;
  readonly sugestaoAutomatica: SugestaoAutomatica;
}
