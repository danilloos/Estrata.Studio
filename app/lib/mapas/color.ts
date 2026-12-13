import { CHART_COLORS } from "@/lib/theme/chart-colors";

/**
 * Cor do marker de NC por faixa (StatusBadge: <5% ok, 5-15% atenção, >15%
 * bloqueado) — extraído de `MapasConsolidado.tsx` (Fase 6) na Fase 8.2 pra
 * reuso em `HomeMap.tsx` sem duplicar a mesma lógica pela 2ª vez.
 */
export function corNc(taxaNcPct: number | null): string {
  if (taxaNcPct === null) return CHART_COLORS.mist;
  if (taxaNcPct > 15) return CHART_COLORS.blockDot;
  if (taxaNcPct >= 5) return CHART_COLORS.warnDot;
  return CHART_COLORS.okDot;
}
