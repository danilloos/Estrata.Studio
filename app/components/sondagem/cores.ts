import { CHART_COLORS } from "@/lib/theme/chart-colors";
import type { TipoSondagem } from "@/lib/domain/sondagem/nbr6484";

/** Categórico D26 — um matiz por tipo, nunca o acento do tenant. */
export const COR_TIPO: Readonly<Record<TipoSondagem, string>> = Object.freeze({
  spt: CHART_COLORS.chartTeal,
  trado: CHART_COLORS.chartOlive,
  poco_inspecao: CHART_COLORS.chartForest,
  pavimento: CHART_COLORS.saffron,
  // Mesma família do pavimento (testemunho é a extração do mesmo pavimento); a paleta D26 não tem matiz livre.
  testemunho: CHART_COLORS.saffron,
  rotativa: CHART_COLORS.chartPlum,
  mista: CHART_COLORS.chartIris,
  dcp: CHART_COLORS.lichen,
});

