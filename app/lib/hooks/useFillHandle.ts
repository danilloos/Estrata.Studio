/**
 * useFillHandle — drag-fill (Excel-like) para tabelas complexas (T-40.B Phase 2a).
 *
 * Implementa o "fill handle" clássico de planilhas: usuário arrasta a partir
 * de uma célula origem para células vizinhas; o hook detecta a direção do
 * drag (vertical ou horizontal), calcula as células destino e invoca
 * `onFill` com o padrão escolhido (`copy` repete o valor; `series` incrementa
 * números — ex.: 12,12,12 → 13,14,15).
 *
 * **API:**
 *
 * ```tsx
 * const fh = useFillHandle({
 *   onFill: (from, to, pattern) => { /* aplicar valores *\/ },
 *   gridRows: 9,
 *   gridCols: 4,
 * });
 *
 * <input onChange={...} />
 * <button
 *   {...fh.handleProps(rowIndex, colIndex)}
 *   className="fill-handle"
 * >⋮</button>
 *
 * {fh.previewRange && <FillOverlay cells={cellsInRange(fh.previewRange)} />}
 * ```
 *
 * **Pointer Events** (não mouse events) — funciona em touch/tablet futuros.
 *
 * **Detecção de direção:** após o usuário arrastar >8px a partir da origem,
 * travamos a direção (vertical OU horizontal) baseada no eixo de maior
 * deslocamento. Isso evita seleção ambígua em diagonais.
 *
 * **Padrão `series`:** se o valor origem for número, sugere incremento por 1.
 * Caso contrário (string/null), cai para `copy`. A UI pode override (botão
 * direito = copy forçado).
 *
 * **Auto-contido:** quando o drag inicia (pointerdown no handle), o hook
 * auto-registra listeners em `window` para `pointermove`, `pointerup` e
 * `keydown` (ESC cancela). Consumer não precisa wire nada além de
 * `handleProps` + renderizar overlay opcional com `previewRange`.
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.3 Princípio 9.
 */

import { useCallback, useEffect, useRef, useState } from "react";

export type FillPattern = "copy" | "series";

export interface CellPos {
  readonly row: number;
  readonly col: number;
}

export interface FillRange {
  readonly from: CellPos;
  readonly to: CellPos;
}

interface ActiveDrag {
  readonly from: CellPos;
  readonly originX: number;
  readonly originY: number;
  readonly direction: "vertical" | "horizontal" | null;
  readonly currentRow: number;
  readonly currentCol: number;
}

interface UseFillHandleOptions {
  readonly gridRows: number;
  readonly gridCols: number;
  readonly onFill: (from: CellPos, to: CellPos, pattern: FillPattern) => void;
  /** Distância mínima em px para travar direção do drag. */
  readonly lockDirectionThreshold?: number;
  /**
   * Padrão a aplicar no auto-commit (pointerup). Default `"copy"`.
   *
   * Overridável pela UI via `FillModeSelector` (T-40.B Phase 2b). O valor é
   * lido via ref no momento do commit — alterar este prop não recria listeners
   * nem perde drag em curso.
   *
   * Para commit programático (API pública `commit`), o caller pode passar
   * pattern explícito override.
   */
  readonly defaultPattern?: FillPattern;
}

interface UseFillHandleResult {
  /** Handlers para spread no elemento fill-handle (canto da célula). */
  readonly handleProps: (row: number, col: number) => {
    readonly onPointerDown: (e: React.PointerEvent) => void;
  };
  /** Estado atual do drag (null quando ocioso). */
  readonly active: ActiveDrag | null;
  /** True quando há drag ativo (atalho para `active !== null`). */
  readonly isActive: boolean;
  /** Range destino atual (células que serão preenchidas se soltar agora). */
  readonly previewRange: FillRange | null;
  /** Aplica o fill com padrão especificado (default = copy). */
  readonly commit: (pattern?: FillPattern) => void;
  /** Cancela drag ativo (ESC ou pointerup fora da grade). */
  readonly cancel: () => void;
}

const DEFAULT_THRESHOLD = 8;
const CELL_SIZE_PX = 28;

function clampIdx(v: number, max: number): number {
  if (v < 0) return 0;
  if (v >= max) return max - 1;
  return v;
}

/**
 * Calcula o range destino entre `from` e `to`. Como arrastar é sempre na
 * direção travada (vertical OU horizontal), apenas um eixo varia.
 */
function buildPreviewRange(
  from: CellPos,
  currentRow: number,
  currentCol: number,
  direction: "vertical" | "horizontal" | null
): FillRange | null {
  if (direction === null) return null;
  if (direction === "vertical") {
    return { from, to: { row: currentRow, col: from.col } };
  }
  return { from, to: { row: from.row, col: currentCol } };
}

/**
 * Hook principal. Auto-registra window listeners quando drag está ativo,
 * para que o consumer só precise spread `handleProps` no elemento handle.
 */
export function useFillHandle({
  gridRows,
  gridCols,
  onFill,
  lockDirectionThreshold = DEFAULT_THRESHOLD,
  defaultPattern = "copy",
}: UseFillHandleOptions): UseFillHandleResult {
  const [active, setActive] = useState<ActiveDrag | null>(null);
  // Ref mutável para acessar estado atual nos window listeners (sem re-bind).
  const activeRef = useRef<ActiveDrag | null>(null);
  const onFillRef = useRef(onFill);
  const boundsRef = useRef<{ rows: number; cols: number }>({
    rows: gridRows,
    cols: gridCols,
  });
  const thresholdRef = useRef(lockDirectionThreshold);
  const defaultPatternRef = useRef<FillPattern>(defaultPattern);

  onFillRef.current = onFill;
  boundsRef.current = { rows: gridRows, cols: gridCols };
  thresholdRef.current = lockDirectionThreshold;
  defaultPatternRef.current = defaultPattern;

  const updateActive = useCallback((next: ActiveDrag | null) => {
    activeRef.current = next;
    setActive(next);
  }, []);

  const cancel = useCallback(() => {
    updateActive(null);
  }, [updateActive]);

  const commit = useCallback(
    (pattern: FillPattern = "copy") => {
      const current = activeRef.current;
      if (!current) return;
      const range = buildPreviewRange(
        current.from,
        current.currentRow,
        current.currentCol,
        current.direction
      );
      if (!range) {
        updateActive(null);
        return;
      }
      if (range.from.row === range.to.row && range.from.col === range.to.col) {
        updateActive(null);
        return;
      }
      onFillRef.current(range.from, range.to, pattern);
      updateActive(null);
    },
    [updateActive]
  );

  // ----------------------------------------------------------------
  // Window listeners (auto-contido) — registrados quando drag ativa.
  // ----------------------------------------------------------------
  useEffect(() => {
    if (!active) return;

    const handlePointerMove = (e: PointerEvent) => {
      const current = activeRef.current;
      if (!current) return;

      const dx = e.clientX - current.originX;
      const dy = e.clientY - current.originY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      let direction = current.direction;
      if (direction === null) {
        const maxOffset = Math.max(absX, absY);
        if (maxOffset < thresholdRef.current) return;
        direction = absY > absX ? "vertical" : "horizontal";
      }

      const deltaCells =
        direction === "vertical"
          ? Math.round(dy / CELL_SIZE_PX)
          : Math.round(dx / CELL_SIZE_PX);

      const { rows, cols } = boundsRef.current;
      const nextRow =
        direction === "vertical"
          ? clampIdx(current.from.row + deltaCells, rows)
          : current.from.row;
      const nextCol =
        direction === "horizontal"
          ? clampIdx(current.from.col + deltaCells, cols)
          : current.from.col;

      if (
        nextRow !== current.currentRow ||
        nextCol !== current.currentCol ||
        direction !== current.direction
      ) {
        updateActive({
          ...current,
          direction,
          currentRow: nextRow,
          currentCol: nextCol,
        });
      }
    };

    const handlePointerUp = () => {
      // Auto-commit com pattern default (defaultPatternRef — overridável pela UI).
      commit(defaultPatternRef.current);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        cancel();
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [active, commit, cancel, updateActive]);

  const handleProps = useCallback(
    (row: number, col: number) => ({
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const next: ActiveDrag = {
          from: { row, col },
          originX: e.clientX,
          originY: e.clientY,
          direction: null,
          currentRow: row,
          currentCol: col,
        };
        updateActive(next);
        // Pointer capture garante pointermove/pointerup chegarem ao elemento
        // mesmo se o cursor sair dele (redundante com window listeners, mas
        // belt-and-suspenders para browsers que não propagam para window).
        try {
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        } catch {
          // setPointerCapture pode falhar se pointerId inválido; ignorável
          // porque window listeners são o mecanismo primário.
        }
      },
    }),
    [updateActive]
  );

  const previewRange = active
    ? buildPreviewRange(
        active.from,
        active.currentRow,
        active.currentCol,
        active.direction
      )
    : null;

  return {
    handleProps,
    active,
    isActive: active !== null,
    previewRange,
    commit,
    cancel,
  };
}

/**
 * Helper puro: lista de células num range (para overlay highlight).
 * Útil para o componente caller iterar e marcar células destacadas.
 */
export function cellsInRange(range: FillRange): readonly CellPos[] {
  const { from, to } = range;
  const minRow = Math.min(from.row, to.row);
  const maxRow = Math.max(from.row, to.row);
  const minCol = Math.min(from.col, to.col);
  const maxCol = Math.max(from.col, to.col);
  const cells: CellPos[] = [];
  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      cells.push({ row: r, col: c });
    }
  }
  return cells;
}
