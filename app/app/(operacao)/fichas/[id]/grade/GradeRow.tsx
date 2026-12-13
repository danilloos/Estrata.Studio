"use client";

import clsx from "clsx";
import type {
  Campo,
  FichaSpec,
  Inconsistencia,
} from "@/lib/domain/ficha_catalogo/_types";
import { isCampoTravado } from "@/lib/domain/ficha_catalogo/_helpers";
import { GradeTable9Peneiras } from "@/components/fichas/GradeTable9Peneiras";
import { GradeTableReplicates } from "@/components/fichas/GradeTableReplicates";
import { GradeTableLogRows } from "@/components/fichas/GradeTableLogRows";
import { GradePolynomial } from "@/components/fichas/GradePolynomial";
import type { FillPattern } from "@/lib/hooks/useFillHandle";
import { GradeCell } from "./GradeCell";
import { pickWorstSeverity } from "./_helpers";

/**
 * Uma linha da GradeFicha: rótulo + input + unidade + live calc. T-53 fatia 6.
 *
 * É o maior dos sub-componentes porque concentra o dispatch dos tipos
 * complexos (9 peneiras / replicates / log rows / polynomial), que substituem
 * a célula simples quando o campo tem `tableConfig`.
 */


/**
 * Monta o tooltip de auditoria do marcador `ƒ` (revisão 2026-08-29).
 *
 * A grade já mostrava que o campo é calculado, mas não DE ONDE vem o
 * critério — numa conferência de auditoria isso obrigava a abrir o
 * catálogo TS. Agora o tooltip carrega fórmula + fonte normativa + nota
 * (hipóteses, limites, correções registradas), que são exatamente os
 * campos `formula_expr` / `norma` / `nota` do `FichaSpec`.
 *
 * `title` nativo em vez de popover: funciona em impressão/leitor de tela,
 * não depende de JS e sobrevive ao modo read-only da ficha validada.
 */
export function buildFormulaTooltip(
  expr?: string,
  norma?: string,
  nota?: string,
): string {
  const partes: string[] = ["Campo calculado por fórmula"];
  if (expr) partes.push(`\n= ${expr}`);
  if (norma) partes.push(`\nFonte: ${norma}`);
  if (nota) partes.push(`\n${nota}`);
  return partes.join("");
}

interface GradeRowProps {
  readonly campo: Campo;
  readonly value: unknown;
  /** Todos os valores mesclados da ficha — contexto para table_log_rows. */
  readonly allValues: Readonly<Record<string, unknown>>;
  readonly formulaTex?: string;
  /**
   * Proveniência da fórmula que deriva este campo (revisão 2026-08-29):
   * expressão legível, norma-fonte e nota. Alimentam o tooltip do marcador
   * `ƒ` — é o que um auditor consulta para conferir de onde saiu o número
   * sem precisar abrir o catálogo.
   */
  readonly formulaExpr?: string;
  readonly formulaNorma?: string;
  readonly formulaNota?: string;
  readonly inconsistencias: readonly Inconsistencia[];
  readonly isReadOnly: boolean;
  readonly isCurrent: boolean;
  readonly isEditing: boolean;
  readonly rowIndex: number;
  readonly fillPattern?: FillPattern;
  readonly onChange: (value: unknown) => void;
  readonly onFocusCell: () => void;
  readonly onStartEdit: () => void;
}

export function GradeRow({
  campo,
  value,
  allValues,
  formulaTex,
  formulaExpr,
  formulaNorma,
  formulaNota,
  inconsistencias,
  isReadOnly,
  isCurrent,
  isEditing,
  rowIndex,
  fillPattern,
  onChange,
  onFocusCell,
  onStartEdit,
}: GradeRowProps) {
  const worstSev = pickWorstSeverity(inconsistencias);
  // T-80: estado "travada" da grade (DS §Grade) — distinto de formula_output.
  const isTravado = isCampoTravado(campo, allValues);

  if (campo.tipo === "table_log_rows") {
    return (
      <tr
        onClick={onFocusCell}
        className={clsx(
          "border-b border-subtle/60 transition-colors",
          isCurrent ? "bg-section-overview/20" : "hover:bg-parchment/30",
        )}
        data-testid={`grade-ficha-row-${campo.name}`}
        data-current={isCurrent ? "true" : "false"}
      >
        <td colSpan={4} className="p-2">
          <GradeTableLogRows
            campo={campo}
            value={value}
            severidade={worstSev}
            isReadOnly={isReadOnly}
            atributosContext={allValues}
            onChange={(linhas) => onChange(linhas)}
          />
        </td>
      </tr>
    );
  }

  // T-40.B Phase 2a: tipos complexos recebem sub-tabela em colSpan=4.
  if (campo.tipo === "table_9peneiras") {
    return (
      <tr
        onClick={onFocusCell}
        className={clsx(
          "border-b border-subtle/60 transition-colors",
          isCurrent ? "bg-section-overview/20" : "hover:bg-parchment/30",
        )}
        data-testid={`grade-ficha-row-${campo.name}`}
        data-current={isCurrent ? "true" : "false"}
      >
        <td colSpan={4} className="p-2">
          <GradeTable9Peneiras
            campo={campo}
            value={value}
            severidade={worstSev}
            isReadOnly={isReadOnly || isTravado}
            defaultPattern={fillPattern}
            onChange={(row, newValue) => {
              // MesclanewValue no nested shape existente.
              const current =
                typeof value === "object" && value !== null
                  ? (value as {
                      retida_acumulada?: Record<string, number | null>;
                    })
                  : {};
              const retida = { ...(current.retida_acumulada ?? {}) };
              if (newValue === null) {
                delete retida[row];
              } else {
                retida[row] = newValue;
              }
              onChange({ retida_acumulada: retida });
            }}
            onFillApply={(updates) => {
              // Aplica múltiplas atualizações atômicas no nested shape.
              const current =
                typeof value === "object" && value !== null
                  ? (value as {
                      retida_acumulada?: Record<string, number | null>;
                    })
                  : {};
              const retida = { ...(current.retida_acumulada ?? {}) };
              for (const [row, v] of updates) {
                if (v === null) {
                  delete retida[row];
                } else {
                  retida[row] = v;
                }
              }
              onChange({ retida_acumulada: retida });
            }}
          />
        </td>
      </tr>
    );
  }

  if (campo.tipo === "table_replicates") {
    return (
      <tr
        onClick={onFocusCell}
        className={clsx(
          "border-b border-subtle/60 transition-colors",
          isCurrent ? "bg-section-overview/20" : "hover:bg-parchment/30",
        )}
        data-testid={`grade-ficha-row-${campo.name}`}
        data-current={isCurrent ? "true" : "false"}
      >
        <td colSpan={4} className="p-2">
          <GradeTableReplicates
            campo={campo}
            value={value}
            severidade={worstSev}
            isReadOnly={isReadOnly}
            defaultPattern={fillPattern}
            onChange={(col, row, newValue) => {
              const current =
                typeof value === "object" && value !== null
                  ? (value as {
                      values?: Record<string, Record<string, number | null>>;
                    })
                  : {};
              const values = { ...(current.values ?? {}) };
              const colObj = { ...(values[col] ?? {}) };
              if (newValue === null) {
                delete colObj[row];
              } else {
                colObj[row] = newValue;
              }
              values[col] = colObj;
              onChange({ values });
            }}
            onFillApply={(updates) => {
              const current =
                typeof value === "object" && value !== null
                  ? (value as {
                      values?: Record<string, Record<string, number | null>>;
                    })
                  : {};
              const values = { ...(current.values ?? {}) };
              for (const [col, row, v] of updates) {
                const colObj = { ...(values[col] ?? {}) };
                if (v === null) {
                  delete colObj[row];
                } else {
                  colObj[row] = v;
                }
                values[col] = colObj;
              }
              onChange({ values });
            }}
          />
        </td>
      </tr>
    );
  }

  if (campo.tipo === "polynomial_lookup") {
    return (
      <tr
        onClick={onFocusCell}
        className={clsx(
          "border-b border-subtle/60 transition-colors",
          isCurrent ? "bg-section-overview/20" : "hover:bg-parchment/30",
        )}
        data-testid={`grade-ficha-row-${campo.name}`}
        data-current={isCurrent ? "true" : "false"}
      >
        <td colSpan={4} className="p-2">
          <GradePolynomial
            campo={campo}
            value={value}
            severidade={worstSev}
            isReadOnly={isReadOnly}
            onChange={(points) => onChange({ points })}
          />
        </td>
      </tr>
    );
  }

  return (
    <tr
      onClick={onFocusCell}
      className={clsx(
        "border-b border-subtle/60 transition-colors",
        isCurrent ? "bg-section-overview/20" : "hover:bg-parchment/30",
      )}
      data-testid={`grade-ficha-row-${campo.name}`}
      data-current={isCurrent ? "true" : "false"}
      data-severity={worstSev ?? undefined}
    >
      {/* Rótulo */}
      <td className="px-3 py-2.5 w-[40%]">
        <label
          htmlFor={`grade-cell-${campo.name}`}
          className="flex items-center gap-1.5 font-sans text-[13px] text-forest-ink"
        >
          <span title={campo.tooltip}>{campo.label}</span>
          {campo.required !== false && (
            <span className="text-status-block-dot">*</span>
          )}
          {/*
  Marcador de campo calculado. Depende de EXISTIR fórmula, não de ela
  ter TeX: `formula_tex` é opcional no catálogo (a maioria das ~88
  fórmulas do FE20 é estatística e não tem TeX), e a condição antiga
  (`formulaTex &&`) deixava esses campos sem nenhuma proveniência —
  exatamente os que o auditor mais precisa conferir.
*/}
          {(formulaExpr || formulaTex) && (
            <span
              className="text-accent-500 text-[10px] cursor-help"
              title={buildFormulaTooltip(
                formulaExpr,
                formulaNorma,
                formulaNota,
              )}
              data-testid={`grade-ficha-formula-info-${campo.name}`}
            >
              ƒ
            </span>
          )}
          {isTravado && (
            <span
              aria-hidden="true"
              className="text-lichen text-[10px]"
              title="Campo travado — não editável neste momento"
            >
              ⚿
            </span>
          )}
        </label>
      </td>

      {/* Input */}
      <td className="px-1 py-1 w-[35%]">
        <GradeCell
          campo={campo}
          value={value}
          isReadOnly={isReadOnly}
          isTravado={isTravado}
          isCurrent={isCurrent}
          isEditing={isEditing}
          severidade={worstSev}
          onChange={onChange}
          onStartEdit={onStartEdit}
        />
      </td>

      {/* Unidade */}
      <td className="px-2 py-2 w-[10%] text-app-label text-lichen font-mono">
        {campo.unidade ?? ""}
      </td>

      {/* Validation message */}
      <td className="px-2 py-2 w-[15%]">
        {inconsistencias.length > 0 && (
          <ul className="space-y-0.5">
            {inconsistencias.slice(0, 2).map((inc, i) => (
              <li
                key={i}
                className={clsx(
                  "text-[10px] font-medium",
                  inc.severidade === "erro" && "text-status-block-dot",
                  inc.severidade === "alerta" && "text-status-warn-dot",
                  inc.severidade === "info" && "text-lichen",
                )}
              >
                {inc.mensagem}
              </li>
            ))}
            {inconsistencias.length > 2 && (
              <li className="text-[10px] text-lichen">
                +{inconsistencias.length - 2} mais
              </li>
            )}
          </ul>
        )}
      </td>
    </tr>
  );
}
