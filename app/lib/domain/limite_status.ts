/**
 * Status contra limite: limite ausente nunca vira "conforme".
 *
 * Os limites máximos em % têm o default de norma 100 (= "sem limite", ver
 * `UMIDADE_AGREGADO_NORMATIVO` em `lib/limite_aceite/schema.ts`). Esse 100, o `null` e a ausência significam
 * "limite não configurado": a tela não afirma conformidade, mostra estado neutro.
 */
export const LIMITE_MAX_PCT_SEM_CONFIG = 100;

export function limiteMaxPctConfigurado(lim: unknown): lim is number {
  return typeof lim === "number" && Number.isFinite(lim) && lim < LIMITE_MAX_PCT_SEM_CONFIG;
}

/** Texto do badge neutro mostrado no lugar do status quando o limite não está configurado. */
export const LIMITE_NAO_CONFIGURADO_ROTULO = "Limite não configurado";
