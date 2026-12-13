/**
 * Regras normativas do ensaio de campo (T-30).
 *
 * Funções PURAS (sem I/O) — testáveis isoladamente. Espelham a decisão de
 * arquitetura do motor FP: regras vivem em TS puro, não em SQL.
 *
 * Autoridade normativa:
 *   - R3: espessura aferida por CP a cada 500m, tolerância ±5% [regra da espessura do contrato]
 *   - R4: teor_aferido desvio escalonado por %RAP [regra do teor por %RAP do contrato]
 *   - R5: gc_percent ≥ meta (assumido 97%) [DNIT 031/2024-ES]
 *
 * Spec: SPECS-Pavicycle.studio.md §M4 §4 + §3.2.
 */

// ----------------------------------------------------------------------------
// R5 — Grau de Compactação (gc_percent) [DNIT 031/2024-ES]
// ----------------------------------------------------------------------------

/**
 * Meta padrão de Grau de Compactação.
 *
 * Spec Módulo 4 §4 R5: "meta numérica ainda não confirmada pela norma geral —
 * é parametrizável por contrato/projeto, assumido ≥97%". Usamos 97 como
 * default até a parametrização por contrato existir (estrutura Fornecedor→
 * Contrato→Obra ainda não modelada — ver memory T-30).
 */
export const META_GC_PERCENT_DEFAULT = 97;

/**
 * Calcula o Grau de Compactação (%).
 *
 *   gc_percent = densidade_cp_extraido / densidade_dosagem_laboratorio × 100
 *
 * Rastreabilidade individual do corpo de prova — GC é medido por corpo de prova extraído, não como valor solto
 * na aplicação (1 aplicação → N pontos de extração).
 *
 * Retorna `null` se densidades inválidas/ausentes (ensaio de deflexão/
 * granulometria sem GC) — o caller decide se persiste NULL ou bloqueia.
 */
export function calcGcPercent(
  densidadeCpExtraido: number | null | undefined,
  densidadeDosagemLaboratorio: number | null | undefined
): number | null {
  if (
    densidadeCpExtraido == null ||
    densidadeDosagemLaboratorio == null ||
    densidadeDosagemLaboratorio === 0
  ) {
    return null;
  }
  return Number(
    ((densidadeCpExtraido / densidadeDosagemLaboratorio) * 100).toFixed(3)
  );
}

export interface AvaliacaoR5 {
  conforme: boolean;
  gcPercent: number | null;
  meta: number;
}

/**
 * Avalia conformidade R5: gc_percent ≥ meta (default 97%).
 *
 * Se `gcPercent` for null (densidades ausentes), retorna `conforme: false`
 * — sem GC medido, não há como atestar conformidade. A UI pode diferenciar
 * "reprovado" (gc < meta) de "sem dado" (gc null) via o campo `gcPercent`.
 */
export function avaliarR5(
  gcPercent: number | null,
  meta: number = META_GC_PERCENT_DEFAULT
): AvaliacaoR5 {
  return {
    conforme: gcPercent != null && gcPercent >= meta,
    gcPercent,
    meta,
  };
}
