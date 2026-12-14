"use client";

import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import * as Tabs from "@radix-ui/react-tabs";
import type {
  Campo,
  FichaSpec,
  Inconsistencia,
} from "@/lib/domain/ficha_catalogo/_types";
import {
  agruparPorBanda,
  BANDA_HEADER,
} from "@/lib/domain/ficha_catalogo/_bandas";
import { useGradeKeyboard } from "@/lib/hooks/useGradeKeyboard";
import { FillModeSelector } from "@/components/fichas/FillModeSelector";
import type { FillPattern } from "@/lib/hooks/useFillHandle";
import { Toolbar } from "./GradeToolbar";
import { BandaSection } from "./GradeBandaSection";
import { GradeRow } from "./GradeRow";


/**
 * GradeFicha (T-40.B Phase 1) — Excel-like grid para Fichas de Ensaios.
 *
 * Implementa princípios 1-7 da spec §6.5:
 * 1. Bandas colapsáveis por prefixo (cap_, tl_, gr_, ms_, etc.)
 * 2. Sticky headers (cada banda tem `<thead>` próprio)
 * 3. Roving tabindex keyboard nav (useGradeKeyboard)
 * 4. Inline editing (input/select/date conforme tipo)
 * 5. Formula bar (KaTeX TeX da célula ativa)
 * 6. Live recalc (resultado_calc exibido ao lado)
 * 7. Validation edges (borda vermelha/amarela via inconsistencias)
 *
 * **Princípios deferidos para Phase 2:**
 * - Princípio 8 (freeze panes)
 * - Princípio 9 (fill handle)
 * - Princípio 10 (auto-save) — handled by GradeFichaPanel via useFichaAutoSave.
 *
 * **Estrutura:**
 * - `<Toolbar>`: formula bar (KaTeX) + status badges (active cell info).
 * - `<table>` com 1 `<thead>` por banda (sticky) + `<tbody>` com rows.
 * - Cada row: `<GradeCell>` com input/select/date + live value if formula_output.
 *
 * **Read-only:** quando `isReadOnly` (status terminal), inputs recebem `disabled`,
 * auto-save é bloqueado no hook upstream.
 */
export interface GradeFichaProps {
  /** Spec completa da ficha (FE17, FE02, FE20, etc.). */
  readonly spec: FichaSpec;
  /** Valores mesclados (atributos + resultado_bruto + resultado_calc). */
  readonly values: Record<string, unknown>;
  /**
   * Lista de inconsistências ativas (validation runtime).
   * Células com erro/alerta recebem borda vermelha/amarela.
   */
  readonly inconsistencias: readonly Inconsistencia[];
  /** Handler change `(campoName, valor)`. */
  readonly onChange: (campoName: string, valor: unknown) => void;
  /** Quando true, desabilita todos os inputs (status terminal). */
  readonly isReadOnly?: boolean;
  /**
   * Padrão do fill handle (copy/series). Quando undefined, FillModeSelector
   * não é renderizado (caller opt-out). defaultPattern repassado para
   * GradeTable9Peneiras/GradeTableReplicates.
   *
   * **T-40.B Phase 2b (2026-08-04).**
   */
  readonly fillPattern?: FillPattern;
  /** Callback para mudança de fillPattern (quando FillModeSelector é exibido). */
  readonly onFillPatternChange?: (pattern: FillPattern) => void;
}

// ----------------------------------------------------------------------------
// Component
// ----------------------------------------------------------------------------

export function GradeFicha({
  spec,
  values,
  inconsistencias,
  onChange,
  isReadOnly = false,
  fillPattern,
  onFillPatternChange,
}: GradeFichaProps) {
  // === Tabs (Phase 2b) ===
  // Quando `spec.abas` é definido, GradeFicha renderiza Tabs Radix com uma
  // aba por `AbaConfig`. A aba ativa filtra quais campos aparecem na grade.
  // Specs sem `abas` permanecem em painel único (legacy backward-compatible).
  const abas = spec.abas;
  const [activeTab, setActiveTab] = useState<string | null>(
    abas?.[0]?.id ?? null,
  );

  // Campos de dado (atributos + resultado_bruto) — source único.
  const allCampos: readonly Campo[] = useMemo(
    // Campo `oculto` é dado do sistema (gravado por outro controle): não vira célula.
    () => [...spec.atributos, ...spec.resultado_bruto].filter((c) => !c.oculto),
    [spec.atributos, spec.resultado_bruto],
  );

  // Filtro de campos por aba ativa (null = sem filtro, painel único).
  const camposFilter = useMemo(() => {
    if (!abas || !activeTab) return null;
    const aba = abas.find((a) => a.id === activeTab);
    return aba ? new Set(aba.campos) : null;
  }, [abas, activeTab]);

  // Aplica filtro de aba + agrupa por banda.
  const bandas = useMemo(() => {
    const filtered = camposFilter
      ? allCampos.filter((c) => camposFilter.has(c.name))
      : allCampos;
    return agruparPorBanda(filtered);
  }, [allCampos, camposFilter]);

  // Estado UI: bandas colapsadas (Set de labels).
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggleBanda = (banda: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(banda)) next.delete(banda);
      else next.add(banda);
      return next;
    });
  };

  // Mapa flat de campos navegáveis (1D para useGradeKeyboard).
  const flatCampos = useMemo(() => {
    const flat: Campo[] = [];
    for (const grupo of bandas) {
      if (collapsed.has(grupo.banda)) continue;
      flat.push(...grupo.campos);
    }
    return flat;
  }, [bandas, collapsed]);

  const kb = useGradeKeyboard({
    rowCount: flatCampos.length,
    initial: 0,
  });

  // Clamp kb.current quando aba muda (campos visíveis podem diminuir).
  // Previne cursor apontar para célula inexistente.
  useEffect(() => {
    if (kb.current >= flatCampos.length) {
      kb.setCurrent(Math.max(0, flatCampos.length - 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, flatCampos.length]);

  // Inconsistências indexadas por `campo.name` para lookup O(1).
  const incByCampo = useMemo(() => {
    const map = new Map<string, Inconsistencia[]>();
    for (const inc of inconsistencias) {
      const arr = map.get(inc.campo) ?? [];
      arr.push(inc);
      map.set(inc.campo, arr);
    }
    return map;
  }, [inconsistencias]);

  // FormulaTeX da célula ativa (lookup em spec.formulas pelo output).
  const activeCampo = flatCampos[kb.current];
  const activeFormula = useMemo(() => {
    if (!activeCampo) return null;
    return spec.formulas.find((f) => f.output === activeCampo.name) ?? null;
  }, [spec.formulas, activeCampo]);

  // Índice flat acumulado por banda (para saber qual cell é qual).
  let flatIdx = -1;

  // Determina se FillModeSelector deve ser renderizado (apenas quando
  // caller passou fillPattern + onFillPatternChange).
  const showFillModeSelector: boolean =
    fillPattern !== undefined && onFillPatternChange !== undefined;

  return (
    <div
      className="flex flex-col gap-3"
      data-testid="grade-ficha"
      data-fe-code={spec.fe_code}
      data-readonly={isReadOnly ? "true" : "false"}
      data-has-tabs={abas && abas.length > 0 ? "true" : "false"}
      data-active-tab={activeTab ?? ""}
    >
      {/* === Toolbar / Formula Bar === */}
      <Toolbar
        activeCampo={activeCampo}
        activeFormula={activeFormula}
        inconsistenciasCount={inconsistencias.length}
        isReadOnly={isReadOnly}
        fillPattern={fillPattern}
        onFillPatternChange={onFillPatternChange}
        showFillModeSelector={showFillModeSelector}
      />

      {/* === Tabs (apenas quando spec.abas definido) === */}
      {abas && abas.length > 0 && (
        <Tabs.Root
          value={activeTab ?? undefined}
          onValueChange={setActiveTab}
          className="w-full"
          data-testid="grade-ficha-tabs"
        >
          <Tabs.List
            className="flex items-center gap-1 border-b border-subtle max-lg:overflow-x-auto max-lg:pb-px"
            data-testid="grade-ficha-tabs-list"
          >
            {abas.map((aba) => (
              <Tabs.Trigger
                key={aba.id}
                value={aba.id}
                className={clsx(
                  "px-4 py-2 text-app-body font-semibold shrink-0 whitespace-nowrap max-lg:min-h-11",
                  "border-b-2 -mb-px transition-colors",
                  "data-[state=active]:border-forest-ink data-[state=active]:text-forest-ink",
                  "data-[state=inactive]:border-transparent data-[state=inactive]:text-lichen",
                  "data-[state=inactive]:hover:text-forest-ink",
                  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/30",
                )}
                data-testid={`grade-ficha-tab-trigger-${aba.id}`}
                data-state={activeTab === aba.id ? "active" : "inactive"}
              >
                {aba.label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs.Root>
      )}

      {/* === Grade === */}
      {/* overflow-x-auto (não overflow-hidden): em viewport de tablet
(portrait ~768-1024px), 4 colunas de largura fixa não cabem —
scroll horizontal evita cortar conteúdo em vez de clipá-lo. */}
      <div className="border border-subtle rounded-lg overflow-x-auto bg-paper">
        <table
          className="w-full min-w-[640px] border-collapse"
          onKeyDown={kb.handleKeyDown}
          data-testid="grade-ficha-table"
        >
          <tbody>
            {bandas.map((grupo) => {
              const isCollapsed = collapsed.has(grupo.banda);
              return (
                <BandaSection
                  key={grupo.banda}
                  banda={grupo.banda}
                  campos={grupo.campos}
                  isCollapsed={isCollapsed}
                  onToggle={() => toggleBanda(grupo.banda)}
                  isHeader={grupo.banda === BANDA_HEADER}
                >
                  {grupo.campos.map((campo) => {
                    flatIdx += 1;
                    const idx = flatIdx;
                    const value = values[campo.name];
                    const incs = incByCampo.get(campo.name) ?? [];
                    const formula = spec.formulas.find(
                      (f) => f.output === campo.name,
                    );
                    return (
                      <GradeRow
                        key={campo.name}
                        campo={campo}
                        value={value}
                        allValues={values}
                        formulaTex={formula?.formula_tex}
                        formulaExpr={formula?.formula_expr}
                        formulaNorma={formula?.norma}
                        formulaNota={formula?.nota}
                        inconsistencias={incs}
                        isReadOnly={isReadOnly}
                        isCurrent={idx === kb.current}
                        isEditing={idx === kb.current && kb.isEditing}
                        rowIndex={idx}
                        fillPattern={fillPattern}
                        onChange={(v) => onChange(campo.name, v)}
                        onFocusCell={() => kb.setCurrent(idx)}
                        onStartEdit={() => {
                          kb.setCurrent(idx);
                          kb.startEditing();
                        }}
                      />
                    );
                  })}
                </BandaSection>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
