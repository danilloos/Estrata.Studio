"use client";

import { useState, useCallback, type KeyboardEvent } from "react";

/**
 * useGradeKeyboard (T-40.B Phase 1) — Roving tabindex keyboard nav.
 *
 * Pattern WAI-ARIA: mantém um único `current` cell com `tabIndex=0`; todos os
 * demais cells da grade recebem `tabIndex=-1`. Navigation reatribui o
 * `current`, mantendo o tab order limpo (Tab pula direto para a grade sem
 * precisar Tab through cada célula).
 *
 * **Teclas suportadas:**
 *   - `Tab` / `Shift+Tab` — próxima célula / anterior
 *   - `Enter` — entra em modo edição (ou confirma edição e move para baixo)
 *   - `ArrowUp` / `ArrowDown` — navega vertical (sem editar)
 *   - `F2` — entra em modo edição (cursor no fim via input.focus + select)
 *   - `Escape` — cancela edição
 *   - `Ctrl+Home` / `Ctrl+End` — primeira / última célula
 *
 * **Por que 1D em vez de 2D:** Wave 1 specs têm flat campo list por FE
 * (FE17 CAP, FE20 Marshall, FE02 ISC/CBR). Cada row da grade = um campo.
 * Layout 2D (rows × cols) fica para Phase 2 quando adicionarmos tabs nativas.
 *
 * Estado mínimo (`current`, `isEditing`) — hook não toca em DOM; o consumer
 * aplica `ref.focus()` + `ref.select()` quando `isEditing && isCurrent`.
 */
export interface CellPos {
  readonly row: number;
}

export interface UseGradeKeyboardOptions {
  /** Total de linhas navegáveis (uma por campo da spec). */
  readonly rowCount: number;
  /** Linha inicial (default 0). */
  readonly initial?: number;
}

export interface UseGradeKeyboardResult {
  /** Linha atualmente focada (índice flat em ordem de renderização). */
  readonly current: number;
  readonly isEditing: boolean;
  readonly setCurrent: (row: number) => void;
  readonly startEditing: () => void;
  readonly stopEditing: () => void;
  readonly handleKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

/**
 * Hook de navegação por teclado para a GradeFicha.
 *
 * Consumer pattern:
 * ```tsx
 * const kb = useGradeKeyboard({ rowCount: campos.length });
 * // Para cada cell:
 * <input
 *   ref={(el) => { if (i === kb.current) el?.focus(); }}
 *   tabIndex={i === kb.current ? 0 : -1}
 *   onKeyDown={kb.handleKeyDown}
 *   readOnly={!kb.isEditing || i !== kb.current}
 * />
 * ```
 */
export function useGradeKeyboard(
  opts: UseGradeKeyboardOptions
): UseGradeKeyboardResult {
  const { rowCount, initial = 0 } = opts;
  const [current, setCurrentState] = useState<number>(initial);
  const [isEditing, setIsEditing] = useState(false);

  const move = useCallback(
    (delta: number) => {
      setCurrentState((prev) => {
        const next = prev + delta;
        if (next < 0) return 0;
        if (next > rowCount - 1) return rowCount - 1;
        return next;
      });
      setIsEditing(false);
    },
    [rowCount]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const shift = e.shiftKey;
      switch (e.key) {
        case "Tab":
          e.preventDefault();
          move(shift ? -1 : 1);
          break;
        case "Enter":
          e.preventDefault();
          if (isEditing) {
            setIsEditing(false);
            move(shift ? -1 : 1);
          } else {
            setIsEditing(true);
          }
          break;
        case "Escape":
          if (isEditing) {
            setIsEditing(false);
            e.preventDefault();
          }
          break;
        case "F2":
          e.preventDefault();
          setIsEditing(true);
          break;
        case "ArrowUp":
          e.preventDefault();
          move(-1);
          break;
        case "ArrowDown":
          e.preventDefault();
          move(1);
          break;
        case "Home":
          if (e.ctrlKey) {
            e.preventDefault();
            setCurrentState(0);
            setIsEditing(false);
          }
          break;
        case "End":
          if (e.ctrlKey) {
            e.preventDefault();
            setCurrentState(Math.max(0, rowCount - 1));
            setIsEditing(false);
          }
          break;
      }
    },
    [rowCount, isEditing, move]
  );

  return {
    current,
    isEditing,
    setCurrent: setCurrentState,
    startEditing: () => setIsEditing(true),
    stopEditing: () => setIsEditing(false),
    handleKeyDown,
  };
}
