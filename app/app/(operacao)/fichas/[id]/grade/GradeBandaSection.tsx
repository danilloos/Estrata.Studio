"use client";

import { SetaIcon } from "@/components/icons/sinais";
import clsx from "clsx";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";
import { slugifyBanda } from "./_helpers";

/** Grupo colapsável de rows da GradeFicha. T-53 fatia 6. */

interface BandaSectionProps {
  readonly banda: string;
  readonly campos: readonly Campo[];
  readonly isCollapsed: boolean;
  readonly onToggle: () => void;
  readonly isHeader: boolean;
  readonly children: React.ReactNode;
}

export function BandaSection({
  banda,
  campos,
  isCollapsed,
  onToggle,
  isHeader,
  children,
}: BandaSectionProps) {
  return (
    <>
      <tr
        onClick={onToggle}
        className="cursor-pointer select-none bg-parchment/60 hover:bg-parchment transition-colors sticky top-0 z-10"
        data-testid={`grade-ficha-banda-${slugifyBanda(banda)}`}
        data-collapsed={isCollapsed ? "true" : "false"}
      >
        {/* T-70: py-3 (não py-2) — alvo de toque ≥44px para o toggle
colapsar/expandir, a interação mais repetida numa prancheta. */}
        <th
          colSpan={4}
          className="text-left px-3 py-3 border-b border-subtle"
          scope="rowgroup"
        >
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="text-lichen"
              data-testid={`grade-ficha-banda-arrow-${slugifyBanda(banda)}`}
            >
              <SetaIcon para={isCollapsed ? "direita" : "baixo"} />
            </span>
            <span
              className={clsx(
                "font-sans",
                isHeader
                  ? "font-semibold text-[12px] text-lichen"
                  : "font-bold text-[12px] text-forest-ink",
              )}
            >
              {banda}
            </span>
            <span className="text-app-label text-lichen">
              ({campos.length})
            </span>
          </div>
        </th>
      </tr>
      {!isCollapsed && <>{children}</>}
    </>
  );
}
