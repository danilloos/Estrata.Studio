"use client";

import clsx from "clsx";

/**
 * DateRangePicker (T-28)
 *
 * Par de `<input type="date">` (início/fim) + botão limpar. Controlado:
 * caller passa `value: { inicio, fim }` (ambos string ISO YYYY-MM-DD ou null)
 * e `onChange` para receber o novo par.
 *
 * Estado no URL (SSR-friendly): o caller (toolbar) tipicamente lê
 * searchParams e usa `router.push()` para propagar mudanças — sem state
 * client duplicado.
 *
 * Acessibilidade: cada input tem `<label>` visível (uppercase 11px) e
 * `aria-label` no botão limpar.
 *
 * Não inclui `min`/`max` automáticos — caller pode passar restrições
 * (ex.: não permitir dataFim futura). Default é sem limite.
 */
export interface DateRangeValue {
inicio: string | null;
fim: string | null;
}

export interface DateRangePickerProps {
value: DateRangeValue;
onChange: (next: DateRangeValue) => void;
/** Limite inferior aceito pelos inputs. */
min?: string;
/** Limite superior aceito pelos inputs. */
max?: string;
/** Rótulo do grupo (aria-label). Default: "Intervalo de datas". */
ariaLabel?: string;
/** Rótulo do input inicial. Default: "Início". */
startLabel?: string;
/** Rótulo do input final. Default: "Fim". */
endLabel?: string;
/** Exibe botão limpar mesmo quando ambos vazios. Default: false. */
alwaysShowClear?: boolean;
}

export function DateRangePicker({
value,
onChange,
min,
max,
ariaLabel = "Intervalo de datas",
startLabel = "Início",
endLabel = "Fim",
alwaysShowClear = false,
}: DateRangePickerProps) {
const hasAny = value.inicio !== null || value.fim !== null;

return (
<div
role="group"
aria-label={ariaLabel}
className="inline-flex items-end gap-2"
data-testid="date-range-picker"
>
<DateField
id="date-range-inicio"
label={startLabel}
value={value.inicio}
min={min}
max={value.fim ?? max}
onChange={(iso) => onChange({ ...value, inicio: iso })}
/>
<span aria-hidden className="text-lichen text-app-body pb-2">—</span>
<DateField
id="date-range-fim"
label={endLabel}
value={value.fim}
min={value.inicio ?? min}
max={max}
onChange={(iso) => onChange({ ...value, fim: iso })}
/>
{(hasAny || alwaysShowClear) && (
<button
type="button"
onClick={() => onChange({ inicio: null, fim: null })}
aria-label="Limpar intervalo de datas"
className="ml-1 px-2 py-2 rounded-md text-app-label text-lichen hover:text-forest-ink hover:bg-parchment"
data-testid="date-range-clear"
>
Limpar
</button>
)}
</div>
);
}

// ---- sub-componentes ----

interface DateFieldProps {
id: string;
label: string;
value: string | null;
min?: string;
max?: string;
onChange: (iso: string | null) => void;
}

function DateField({ id, label, value, min, max, onChange }: DateFieldProps) {
return (
<div className="flex flex-col gap-1">
<label
htmlFor={id}
className="text-label-sm uppercase tracking-[0.06em] font-semibold text-lichen"
>
{label}
</label>
<input
id={id}
type="date"
value={value ?? ""}
min={min ?? undefined}
max={max ?? undefined}
onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
className={clsx(
"bg-paper border border-input rounded-md",
"px-2.5 py-1.5 text-app-body text-forest-ink",
"focus:outline-hidden focus:ring-1 focus:ring-accent-500 focus:border-accent-500"
)}
data-testid={`date-range-${id.split("-").pop()}`}
/>
</div>
);
}
