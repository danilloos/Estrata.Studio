import clsx from "clsx";

/**
 * DetailField — rótulo uppercase + valor (ou "—" se vazio) nas telas de
 * detalhe. T-217 item 9: substitui o `Field` local de `EnsaioDetalhe`,
 * `FichaDetalhe` e `LoteDetalhe`. `NfeDetalhe` mantém o seu: usa
 * `text-body-sm`/`text-caption` (tokens de tamanho diferentes).
 */
export interface DetailFieldProps {
  label: string;
  value: string | null | undefined;
  /** Linha secundária abaixo do valor. */
  sub?: string | null;
  /** Preserva quebras de linha do valor. */
  multiline?: boolean;
  /** Tooltip discreto no valor (T-92). */
  title?: string;
  "data-testid"?: string;
}

export function DetailField({
  label,
  value,
  sub,
  multiline,
  title,
  "data-testid": testId,
}: DetailFieldProps) {
  const hasValue = value !== null && value !== "" && value !== undefined;
  return (
    <div data-testid={testId}>
      <dt className="font-sans font-semibold text-lichen text-[10.5px] uppercase tracking-[0.04em] mb-1.5">
        {label}
      </dt>
      <dd
        className={clsx(
          "font-sans font-semibold text-forest-ink text-app-body",
          multiline && "whitespace-pre-wrap wrap-break-word"
        )}
        title={title}
      >
        {hasValue ? value : "—"}
      </dd>
      {sub ? <p className="text-app-label text-lichen mt-0.5">{sub}</p> : null}
    </div>
  );
}
