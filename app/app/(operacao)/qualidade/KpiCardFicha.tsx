"use client";

import { useRouter } from "next/navigation";
import { KpiCard, type KpiCardProps } from "@/components/ui/KpiCard";

/**
 * KpiCardFicha (T-40.0)
 *
 * Wrapper client-side sobre `KpiCard` (componente de apresentação T-06).
 * Adiciona:
 *   - Click → `router.push(drilldownHref)` quando `drilldownHref` é definido.
 *   - Cursor pointer + role="button" + tabIndex=0 para acessibilidade.
 *   - Atributos data-* para integração/E2E.
 *
 * Padrão espelha `lotes/KpiCardLote` (não existe — lote usa KpiCard direto
 * em /home; aqui criamos wrapper porque qualidade tem drilldown semântico
 * por card para filtros pré-aplicados em /fichas).
 */
export interface KpiCardFichaProps extends KpiCardProps {
  /** Rota de drilldown. Quando null/undefined, card não é clicável. */
  drilldownHref?: string | null;
  /** Identificador do card (ex.: "ensaios-no-mes"). */
  cardId: string;
}

export function KpiCardFicha({
  drilldownHref,
  cardId,
  className,
  ...kpiProps
}: KpiCardFichaProps) {
  const router = useRouter();
  const clickable = Boolean(drilldownHref);

  const handleClick = () => {
    if (drilldownHref) {
      router.push(drilldownHref);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!clickable) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleClick();
    }
  };

  return (
    <div
      onClick={clickable ? handleClick : undefined}
      onKeyDown={handleKeyDown}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={
        clickable ? `Ver detalhes de ${kpiProps.label}` : undefined
      }
      data-testid={`kpi-card-${cardId}`}
      data-drilldown-href={drilldownHref ?? undefined}
      data-clickable={clickable ? "true" : "false"}
      className={[
        clickable
          ? "cursor-pointer hover:shadow-lg transition-shadow rounded-lg"
          : "",
        className ?? "",
      ].join(" ")}
    >
      <KpiCard {...kpiProps} />
    </div>
  );
}
