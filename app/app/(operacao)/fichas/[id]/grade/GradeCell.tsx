"use client";

import { useRef, type KeyboardEvent } from "react";
import clsx from "clsx";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";
import { NumeroInput } from "@/components/fichas/NumeroInput";
import { limitesDe } from "@/lib/domain/ficha_catalogo/_faixas";
import { avaliarDataColeta } from "@/lib/domain/ficha_catalogo/_data_coleta";
import { hojeLocal } from "@/lib/domain/format";
import {
  inputCls,
  tipoToInputType,
  formatInputValue,
  parseInputValue,
  formatDisplay,
  useEffectFocus,
} from "./_helpers";

/** Célula da GradeFicha — input/select/date conforme tipo. T-53 fatia 6. */

interface GradeCellProps {
  readonly campo: Campo;
  readonly value: unknown;
  readonly isReadOnly: boolean;
  /** T-80: estado "travada" da grade — distinto de isReadOnly (ficha terminal). */
  readonly isTravado?: boolean;
  readonly isCurrent: boolean;
  readonly isEditing: boolean;
  readonly severidade: "erro" | "alerta" | "info" | null;
  readonly onChange: (value: unknown) => void;
  readonly onStartEdit: () => void;
}

export function GradeCell({
  campo,
  value,
  isReadOnly,
  isTravado = false,
  isCurrent,
  isEditing,
  severidade,
  onChange,
  onStartEdit,
}: GradeCellProps) {
  const inputRef = useRef<HTMLInputElement | HTMLSelectElement | null>(null);

  // Auto-focus + select quando vira current OU entra em edit mode.
  useEffectFocus(inputRef, isCurrent, isEditing);

  const tabIndex = isCurrent ? 0 : -1;
  const isFormulaOutput = campo.tipo === "formula_output";
  const isLocked = isReadOnly || isTravado;

  // formula_output: read-only display (live calc).
  if (isFormulaOutput) {
    return (
      <div
        className={clsx(
          "px-2 py-1.5 rounded font-mono text-[13px] font-semibold",
          severidade === "erro" && "border border-status-block-dot/60",
          severidade === "alerta" && "border border-status-warn-dot/60",
          !severidade && "border border-subtle",
          "bg-parchment/40 text-forest-ink",
        )}
        data-testid={`grade-cell-${campo.name}`}
        data-formula-output="true"
      >
        {formatDisplay(value)}
      </div>
    );
  }

  // Tipos complexos (table_9peneiras, table_replicates, polynomial_lookup)
  // são despachados em GradeRow ANTES de chegar aqui. Se este branch executa,
  // é bug — o caller deveria ter roteado para a sub-tabela apropriada.
  if (
    campo.tipo === "table_9peneiras" ||
    campo.tipo === "table_replicates" ||
    campo.tipo === "table_log_rows" ||
    campo.tipo === "polynomial_lookup"
  ) {
    // T-52: fica como `console.warn` DE PROPÓSITO. É asserção de
    // desenvolvimento (erro de quem programa, não do usuário) num componente
    // client — `lib/logger` é pino com `import "server-only"` e não roda aqui.
    // O guard de NODE_ENV garante que não vaza para produção.
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[GradeCell] Tipo ${campo.tipo} deveria ter sido despachado em GradeRow.`,
      );
    }
    return null;
  }

  // select — dropdown com options.
  if (campo.tipo === "select" && campo.options) {
    return (
      <select
        ref={inputRef as React.RefObject<HTMLSelectElement>}
        id={`grade-cell-${campo.name}`}
        data-testid={`grade-cell-${campo.name}`}
        data-tipo={campo.tipo}
        tabIndex={tabIndex}
        disabled={isLocked}
        value={(value as string) ?? campo.default ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        onFocus={onStartEdit}
        className={inputCls(severidade, isCurrent, isReadOnly, isTravado)}
      >
        <option value="">—</option>
        {campo.options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }

  // boolean — checkbox inline. T-70: wrapper min-h-11 dá alvo de toque
  // ≥44px em volta do quadrado nativo (que sozinho fica pequeno demais).
  if (campo.tipo === "boolean") {
    return (
      <div className="flex items-center min-h-11">
        <input
          ref={inputRef as React.RefObject<HTMLInputElement>}
          id={`grade-cell-${campo.name}`}
          type="checkbox"
          data-testid={`grade-cell-${campo.name}`}
          data-tipo={campo.tipo}
          tabIndex={tabIndex}
          disabled={isLocked}
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          onFocus={onStartEdit}
          className={clsx(
            "h-6 w-6",
            severidade === "erro" && "ring-2 ring-status-block-dot/40",
            severidade === "alerta" && "ring-2 ring-status-warn-dot/40",
          )}
        />
      </div>
    );
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Backspace/Delete em modo não-edit abre edição.
    if (!isEditing && (e.key === "Backspace" || e.key === "Delete") && !isLocked) {
      e.preventDefault();
      onChange(undefined);
      onStartEdit();
    }
  };

  // T-197: número é texto pt-BR com rascunho (`NumeroInput`), não
  // `type="number"` — o navegador em pt-BR gravava "1.234,5" como 1,2345.
  // O bloqueio e o aviso de faixa aparecem no campo (`limites`); o servidor recusa só o bloqueio.
  if (campo.tipo === "number") {
    return (
      <NumeroInput
        ref={inputRef as React.RefObject<HTMLInputElement>}
        id={`grade-cell-${campo.name}`}
        data-testid={`grade-cell-${campo.name}`}
        data-tipo={campo.tipo}
        tabIndex={tabIndex}
        disabled={isLocked}
        placeholder={campo.placeholder}
        limites={limitesDe(campo)}
        value={typeof value === "number" ? value : null}
        casas={isLocked ? campo.decimals : undefined}
        readOnly={isCurrent && !isEditing}
        onValor={(n) => onChange(n ?? undefined)}
        onFocus={onStartEdit}
        onKeyDown={onKeyDown}
        className={inputCls(severidade, isCurrent, isReadOnly, isTravado)}
      />
    );
  }

  // text/date/time/datetime/multiselect (multiselect não suportado aqui).
  const inputType = tipoToInputType(campo.tipo);

  // Data da coleta: depois de hoje é erro (o servidor recusa); mais de 60 dias é só alerta (grava).
  const dataColeta =
    campo.tipo === "date" && campo.name === "data_coleta" ? avaliarDataColeta(value, hojeLocal()) : null;

  const entrada = (
    <input
      ref={inputRef as React.RefObject<HTMLInputElement>}
      id={`grade-cell-${campo.name}`}
      type={inputType}
      data-testid={`grade-cell-${campo.name}`}
      data-tipo={campo.tipo}
      tabIndex={tabIndex}
      disabled={isLocked}
      placeholder={campo.placeholder}
      value={formatInputValue(value, campo.tipo)}
      readOnly={isCurrent && !isEditing}
      onChange={(e) => onChange(parseInputValue(e.target.value, campo.tipo))}
      onFocus={onStartEdit}
      onKeyDown={onKeyDown}
      className={inputCls(dataColeta?.estado === "bloqueio" ? "erro" : dataColeta?.estado === "aviso" ? "alerta" : severidade, isCurrent, isReadOnly, isTravado)}
    />
  );

  if (!dataColeta || dataColeta.estado === "ok") return entrada;
  return (
    <>
      {entrada}
      <p
        data-testid="data-coleta-aviso"
        role={dataColeta.estado === "bloqueio" ? "alert" : "status"}
        className={clsx(
          "mt-1 text-[12px]",
          dataColeta.estado === "bloqueio" ? "text-status-block-text" : "text-status-warn-text"
        )}
      >
        {dataColeta.mensagem}
      </p>
    </>
  );
}
