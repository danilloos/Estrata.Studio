import type { ReactNode } from "react";
import clsx from "clsx";

/**
 * Chip de liga/desliga de camada de mapa (T-266). Antes era a mesma classe copiada
 * em HomeMap, MapaCamadas (2 grupos) e MapasConsolidado.
 *
 * - `sobreMapa`: chip flutuando por cima do mapa (Home). Mantém a altura visual
 *   compacta e estende a área de toque para 44 px com um `::before` (mesmo padrão
 *   do `SegmentoDeslizante` compacto), para não cobrir o mapa no celular.
 * - Sem `sobreMapa`: chip num painel com quebra de linha; no celular cresce até 44 px.
 */
export interface ChipCamadaProps {
  cor: string;
  ativo: boolean;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
  sobreMapa?: boolean;
}

const BASE =
  "flex items-center gap-1.5 px-2.5 py-1.5 rounded-input border border-data text-app-label font-medium";
const PAINEL = "min-h-11 lg:min-h-0";
const SOBRE_MAPA =
  "relative bg-paper/95 shadow-xs before:absolute before:inset-x-0 before:inset-y-[-7px] before:content-[''] lg:before:hidden";

export function ChipCamada({ cor, ativo, onClick, children, testId, sobreMapa = false }: ChipCamadaProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      data-ativo={ativo}
      aria-pressed={ativo}
      className={clsx(
        BASE,
        sobreMapa ? SOBRE_MAPA : PAINEL,
        ativo ? "text-forest-ink" : clsx("text-lichen", sobreMapa ? "opacity-60" : "opacity-50")
      )}
    >
      <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cor }} aria-hidden="true" />
      {children}
    </button>
  );
}
