import { KpiCard } from "@/components/ui/KpiCard";
import type { UsinagemKpis } from "@/lib/domain/usinagem";

/**
 * UsinagemKpiCards (T-108) — PDF ENG PAV §2.7 "taxa de reprovação de
 * lotes" + §1.6 "desvio médio de teor", na tela `/usinas` (dashboard
 * obra-wide, não por usina — os lotes não são todos vinculados a uma
 * usina específica hoje, ver `usina_id` opcional em `lote_usinagem`).
 *
 * Server component puro — recebe o `UsinagemKpis` já calculado
 * (`lib/lote/queries.ts:getUsinagemKpis` → `calcularUsinagemKpis`).
 *
 * Denominadores explícitos ao lado dos percentuais (mesmo padrão do KPI de
 * contaminação do T-106): "N de M" evita que 100%/0% com amostra pequena
 * pareça mais conclusivo do que é.
 */
export interface UsinagemKpiCardsProps {
  kpis: UsinagemKpis;
}

export function UsinagemKpiCards({ kpis }: UsinagemKpiCardsProps) {
  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-3 gap-4"
      data-testid="usinagem-kpis"
    >
      <KpiCard
        label="Taxa de reprovação de lotes"
        value={
          kpis.taxaReprovacaoPercent === null
            ? "—"
            : kpis.taxaReprovacaoPercent.toLocaleString("pt-BR")
        }
        unidade={kpis.taxaReprovacaoPercent === null ? undefined : "%"}
        valorAnimado={kpis.taxaReprovacaoPercent ?? undefined}
      />
      <KpiCard
        label="Lotes reprovados"
        value={`${kpis.lotesReprovados} de ${kpis.lotesAvaliados} avaliados`}
      />
      <KpiCard
        label="Desvio médio de teor"
        value={
          kpis.desvioMedioTeorPP === null
            ? "—"
            : kpis.desvioMedioTeorPP.toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
        }
        unidade={kpis.desvioMedioTeorPP === null ? undefined : "p.p."}
        valorAnimado={kpis.desvioMedioTeorPP ?? undefined}
      />
    </div>
  );
}
