/**
 * Enums do ensaio de campo (T-30).
 *
 * Autoridade: schema SQL em
 *   supabase/migrations/0021_t30_ensaio_campo_corpo_prova.sql
 *     - tabela `ensaio_campo` (tipo_ensaio)
 *
 * Catálogo Módulo 4 §3.2 (4 tipos de ensaio de campo). Espelha o padrão de
 * lib/ensaio/status.ts e lib/trecho/status.ts: union literal + array canônico
 * + mapa pt-BR + typeguard.
 */

// ----------------------------------------------------------------------------
// Tipo de ensaio de campo (Módulo 4 §3.2)
// ----------------------------------------------------------------------------

export type TipoEnsaioCampo =
  | "densidade_in_situ"
  | "extracao_teor"
  | "deflexao_benkelman_fwd"
  | "granulometria";

/**
 * Lista canônica — 4 valores cobrindo o catálogo Módulo 4 §3.2.
 *
 *   densidade_in_situ        → densímetro de areia ou sonda não-nuclear (GC)
 *   extracao_teor            → extração por ignição/retorto (teor de betume)
 *   deflexao_benkelman_fwd   → viga Benkelman ou FWD (deflexão estrutural)
 *   granulometria            → peneiramento de amostra extraída
 */
export const TIPOS_ENSAIO_CAMPO: readonly TipoEnsaioCampo[] = [
  "densidade_in_situ",
  "extracao_teor",
  "deflexao_benkelman_fwd",
  "granulometria",
] as const;

export const TIPO_ENSAIO_CAMPO_LABEL: Readonly<Record<TipoEnsaioCampo, string>> =
  Object.freeze({
    densidade_in_situ: "Densidade in situ",
    extracao_teor: "Extração de teor",
    deflexao_benkelman_fwd: "Deflexão (Benkelman/FWD)",
    granulometria: "Granulometria",
  });

export function isTipoEnsaioCampo(
  value: string
): value is TipoEnsaioCampo {
  return TIPOS_ENSAIO_CAMPO.includes(value as TipoEnsaioCampo);
}
