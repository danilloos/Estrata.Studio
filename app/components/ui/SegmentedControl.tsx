"use client";

import clsx from "clsx";

/**
 * SegmentedControl (T-06)
 * Fonte canônica: `DESIGN.md` (controle segmentado)
 * (Ensaios — seletor Usinagem/Aplicação) e §13 (Obras — Status).
 *
 * Container bg #F2F4F3 (bg-parchment). Opção ativa: bg #045820
 * (bg-forest-ink) texto branco. Opção inativa: texto lichen,
 * hover com leve contraste. Cada opção é um <button>.
 *
 * Genérico sobre T (o tipo do valor). T deve ser comparável (=== ).
 * Compatível com tipos literais TypeScript para discrimar uniões.
 *
 * Estado: controlado (caller passa `value` + `onChange`). Para uso
 * uncontrolled, crie um wrapper com useState.
 */
export interface SegmentedOption<T extends string | number> {
value: T;
label: string;
/** Desabilita esta opção individualmente. */
disabled?: boolean;
}

export interface SegmentedControlProps<T extends string | number> {
options: SegmentedOption<T>[];
value: T;
onChange: (value: T) => void;
/** Rótulo acessível do grupo. Default: "Selecionar opção". */
ariaLabel?: string;
className?: string;
}

export function SegmentedControl<T extends string | number>({
options,
value,
onChange,
ariaLabel = "Selecionar opção",
className,
}: SegmentedControlProps<T>) {
return (
<div
role="radiogroup"
aria-label={ariaLabel}
className={clsx(
// T-65: flex-wrap — com muitas opções (ex.: 6 nas Pendências) o grupo
// quebra linha em telas estreitas em vez de estourar o container.
"inline-flex flex-wrap items-center gap-0.5",
"bg-parchment rounded-md p-0.5",
className
)}
data-segmented-control
data-value={value}
>
{options.map((opt) => {
const ativo = opt.value === value;
return (
<button
key={String(opt.value)}
type="button"
role="radio"
aria-checked={ativo}
disabled={opt.disabled}
onClick={() => !opt.disabled && onChange(opt.value)}
className={clsx(
"min-h-11 lg:min-h-0 px-3 py-1.5 rounded-[6px]",
"text-app-label font-semibold",
"transition-colors duration-100",
"cursor-pointer",
ativo
? "bg-forest-ink text-parchment"
: "bg-transparent text-lichen hover:text-forest-ink",
opt.disabled && "opacity-50 cursor-not-allowed"
)}
data-segmented-option={String(opt.value)}
data-active={ativo ? "true" : "false"}
>
{opt.label}
</button>
);
})}
</div>
);
}
