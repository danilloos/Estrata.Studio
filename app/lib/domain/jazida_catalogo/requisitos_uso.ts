import type { JazidaItemKey } from "./matriz";

/**
 * Requisitos mínimos por uso pretendido e faixas de CBR.
 *
 * Limites de requisitos de pavimentação e faixas de uso por CBR, conforme decisões da Frente CLJ
 * (Handoff §Planos consolidados, T-119):
 *
 * - subleito/reforço: ISC ≥ 20% e expansão = 0 (PAV/13 + PAV/14)
 * - sub-base (FTC): ISC ≥ 40% e expansão = 0 (PAV/15)
 * - base/estabilizada (FATC / solo-brita-cimento): cimento ≤ 5% (PAV/16),
 *   LL < 40% e IP < 18% (PAV/25), solo seco ≤ 40% na mistura
 * - mistura: exige estudo de mistura cadastrado (item `estudo_mistura`)
 *
 * `UsoIndicado` espelha o enum `uso_indicado` da mig 0063 (CHECK da
 * coluna `jazida_analise.uso_indicado`) — valores canônicos do banco.
 * `uso_nao_estrutural` e `sem_indicacao` não têm requisitos mínimos
 * estruturais e por isso não entram em `REQUISITOS_USO`.
 *
 * Espelha `SPECS-Pavicycle.studio.md §Jazidas`.
 */

// ----------------------------------------------------------------------------
// Uso indicado (enum canônico mig 0063)
// ----------------------------------------------------------------------------

export type UsoIndicado =
  | "subleito"
  | "reforco"
  | "sub_base"
  | "base"
  | "estabilizada"
  | "mistura"
  | "uso_nao_estrutural"
  | "sem_indicacao";

export const USO_INDICADO_LABEL: Readonly<Record<UsoIndicado, string>> = {
  subleito: "Subleito",
  reforco: "Reforço do subleito",
  sub_base: "Sub-base",
  base: "Base",
  estabilizada: "Base estabilizada",
  mistura: "Mistura (estudo específico)",
  uso_nao_estrutural: "Uso não estrutural",
  sem_indicacao: "Sem indicação",
};

/** Usos com papel estrutural no pavimento — alvo dos requisitos mínimos. */
export const USOS_PAVIMENTACAO = ["subleito", "reforco", "sub_base", "base", "estabilizada"] as const;

export type UsoPavimentacional = (typeof USOS_PAVIMENTACAO)[number];

/** Usos que possuem envelope normativo ou pré-requisito de evidência. */
export type UsoRequisitado = UsoPavimentacional | "mistura";

// ----------------------------------------------------------------------------
// Requisitos mínimos por uso
// ----------------------------------------------------------------------------

export interface RequisitoUso {
  readonly uso: UsoIndicado;
  /** Normas que fundamentam os limites (referência de laudo). */
  readonly insRefs: readonly string[];
  /** ISC (%) mínimo exigido. */
  readonly iscMinPct?: number;
  /** Expansão (%) máxima admissível. */
  readonly expansaoMaxPct?: number;
  /** LL (%) máximo — solo-brita-cimento (PAV/25). */
  readonly llMaxPct?: number;
  /** IP (%) máximo — solo-brita-cimento (PAV/25). */
  readonly ipMaxPct?: number;
  /** Teor de cimento (%) máximo — FATC (PAV/16). */
  readonly cimentoMaxPct?: number;
  /** Teor de solo seco (%) máximo na mistura solo-brita (PAV/25). */
  readonly soloSecoMaxPct?: number;
  /** Item da matriz de evidências exigido para habilitar o uso. */
  readonly exigeItem?: JazidaItemKey;
}

export const REQUISITOS_USO: Readonly<Record<UsoRequisitado, RequisitoUso>> = {
  subleito: {
    uso: "subleito",
    insRefs: ["PAV/13", "PAV/14"],
    iscMinPct: 20,
    expansaoMaxPct: 0,
  },
  reforco: {
    uso: "reforco",
    insRefs: ["PAV/13", "PAV/14"],
    iscMinPct: 20,
    expansaoMaxPct: 0,
  },
  sub_base: {
    uso: "sub_base",
    insRefs: ["PAV/15"],
    iscMinPct: 40,
    expansaoMaxPct: 0,
  },
  base: {
    uso: "base",
    insRefs: ["PAV/25", "PAV/16"],
    llMaxPct: 40,
    ipMaxPct: 18,
    cimentoMaxPct: 5,
    soloSecoMaxPct: 40,
  },
  estabilizada: {
    uso: "estabilizada",
    insRefs: ["PAV/25", "PAV/16"],
    llMaxPct: 40,
    ipMaxPct: 18,
    cimentoMaxPct: 5,
    soloSecoMaxPct: 40,
  },
  mistura: {
    uso: "mistura",
    insRefs: [],
    exigeItem: "estudo_mistura",
  },
};

// ----------------------------------------------------------------------------
// Faixas de CBR → uso sugerido (ET-GEO/03)
// ----------------------------------------------------------------------------

export type UsoSugeridoCbr = "sub_base" | "reforco" | "subleito" | "insuficiente";

export interface FaixaCbr {
  /** Limite inferior da faixa (%), inclusivo. */
  readonly cbrMinPct: number;
  /** Limite superior da faixa (%), exclusivo; ausente = sem teto. */
  readonly cbrMaxPct?: number;
  readonly usoSugerido: UsoSugeridoCbr;
  readonly label: string;
}

/**
 * Faixas ordenadas do maior CBR para o menor — `find` retorna a primeira
 * que corresponde. Overlap inexistente por construção (max exclusivo).
 */
export const FAIXAS_CBR: readonly FaixaCbr[] = [
  { cbrMinPct: 20, usoSugerido: "sub_base", label: "CBR ≥ 20% — sub-base" },
  { cbrMinPct: 10, cbrMaxPct: 20, usoSugerido: "reforco", label: "10% ≤ CBR < 20% — reforço do subleito" },
  { cbrMinPct: 2, cbrMaxPct: 10, usoSugerido: "subleito", label: "2% ≤ CBR < 10% — subleito" },
  { cbrMinPct: 0, cbrMaxPct: 2, usoSugerido: "insuficiente", label: "CBR < 2% — insuficiente para uso estrutural" },
];

/**
 * Uso estrutural sugerido a partir do CBR (%) do material.
 * Valores fora de toda faixa (ex.: NaN) caem no fallback "insuficiente".
 */
export function usoSugeridoPorCbr(cbrPct: number): UsoSugeridoCbr {
  const faixa = FAIXAS_CBR.find(
    (f) => cbrPct >= f.cbrMinPct && (f.cbrMaxPct === undefined || cbrPct < f.cbrMaxPct)
  );
  return faixa?.usoSugerido ?? "insuficiente";
}
