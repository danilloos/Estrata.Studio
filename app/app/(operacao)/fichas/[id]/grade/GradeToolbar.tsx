"use client";

import { InlineMath } from "react-katex";
import "katex/dist/katex.min.css";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";
import { FillModeSelector } from "@/components/fichas/FillModeSelector";
import type { FillPattern } from "@/lib/hooks/useFillHandle";

/** Formula bar (KaTeX) + badges da célula ativa. T-53 fatia 6. */

interface ToolbarProps {
  readonly activeCampo: Campo | undefined;
  readonly activeFormula: {
    readonly formula_tex?: string;
    readonly output: string;
    readonly formula_expr: string;
    readonly vars: readonly {
      readonly campo: string;
      readonly descricao: string;
    }[];
    /** Fonte normativa da fórmula — exibida como badge para auditoria. */
    readonly norma?: string;
    /** Hipóteses/observações da fórmula — exibidas no title da barra. */
    readonly nota?: string;
  } | null;
  readonly inconsistenciasCount: number;
  readonly isReadOnly: boolean;
  readonly fillPattern?: FillPattern;
  readonly onFillPatternChange?: (pattern: FillPattern) => void;
  readonly showFillModeSelector: boolean;
}

export function Toolbar({
  activeCampo,
  activeFormula,
  inconsistenciasCount,
  isReadOnly,
  fillPattern,
  onFillPatternChange,
  showFillModeSelector,
}: ToolbarProps) {
  return (
    <div
      className="flex items-center gap-3 px-3 py-2 bg-parchment/40 border border-subtle rounded-lg"
      data-testid="grade-ficha-toolbar"
    >
      {/* Identificação da célula ativa */}
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-mono text-[11px] uppercase tracking-wide text-lichen">
          fx
        </span>
        <span className="font-sans font-semibold text-forest-ink text-sm truncate">
          {activeCampo?.label ?? "—"}
        </span>
        {activeCampo?.unidade && (
          <span className="text-app-label text-lichen">
            ({activeCampo.unidade})
          </span>
        )}
      </div>

      {/* Divisor */}
      <div className="w-px h-5 bg-subtle" />

      {/* Formula bar — KaTeX quando formula_tex disponível */}
      <div className="flex-1 min-w-0 overflow-x-auto">
        {activeFormula?.formula_tex ? (
          <span className="text-accent-700">
            <InlineMath math={activeFormula.formula_tex} />
          </span>
        ) : activeFormula ? (
          <code className="font-mono text-[12px] text-forest-ink">
            {activeFormula.formula_expr}
          </code>
        ) : (
          <span className="text-app-label text-lichen italic">
            {activeCampo
              ? "Campo de entrada (sem fórmula derivada)"
              : "Selecione uma célula"}
          </span>
        )}
      </div>

      {/*
  Proveniência normativa (revisão 2026-08-29) — a fórmula sozinha não
  permite conferência de auditoria: o auditor precisa ver DE ONDE o
  critério veio. `norma` vira badge sempre visível; `nota` (hipóteses,
  limites, correções) fica no title do badge para não roubar a linha.
*/}
      {activeFormula?.norma && (
        <span
          className="flex-shrink-0 px-2 py-0.5 rounded-full bg-section-overview/30 text-[11px] font-sans text-forest-ink whitespace-nowrap max-w-[40%] truncate"
          title={
            activeFormula.nota
              ? `${activeFormula.norma}\n\n${activeFormula.nota}`
              : activeFormula.norma
          }
          data-testid="grade-ficha-formula-norma"
        >
          {activeFormula.norma}
        </span>
      )}

      {/* FillModeSelector (Phase 2b) — toggle copy/series para fill handle */}
      {showFillModeSelector && fillPattern && onFillPatternChange && (
        <div
          className="flex items-center gap-2"
          data-testid="grade-ficha-fill-mode"
        >
          <span className="text-app-label text-lichen hidden sm:inline">
            Padrão:
          </span>
          <FillModeSelector
            value={fillPattern}
            onChange={onFillPatternChange}
          />
        </div>
      )}

      {/* Validation count badge */}
      {inconsistenciasCount > 0 && (
        <span
          className="px-2 py-0.5 rounded bg-status-warn-bg text-status-warn-dot text-app-label font-semibold"
          data-testid="grade-ficha-alerts-count"
        >
          {inconsistenciasCount} alerta{inconsistenciasCount > 1 ? "s" : ""}
        </span>
      )}

      {/* Read-only badge */}
      {isReadOnly && (
        <span
          className="px-2 py-0.5 rounded bg-parchment text-lichen text-app-label font-semibold uppercase tracking-wide"
          data-testid="grade-ficha-readonly-badge"
        >
          Somente leitura
        </span>
      )}
    </div>
  );
}
