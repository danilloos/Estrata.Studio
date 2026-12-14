"use client";

import { useState, type ReactNode } from "react";
import clsx from "clsx";

/**
 * TipBasic (T-04)
 * Fonte canônica: `DESIGN.md` (componente TipBasic)
 *
 * Tooltip camada-1: label + ícone "?" cinza circular; hover (ou foco)
 * revela balão escuro (#2E2E2E = bg-forest-ink) com texto branco ACIMA
 * do trigger. Estado puramente local (só hover/focus — sem store, sem
 * portal). Props `label`+`text` espelham o contrato do .dc.html.
 *
 * Acessibilidade: trigger é focusable (tabIndex=0) e o balão tem
 * role="tooltip". O ícone "?" é decorativo (aria-hidden).
 *
 * Cores via tokens: lichen no trigger, graphite (#2E2E2E)
 * no balão — NENHUMA cor hardcoded aqui.
 */
export interface TipBasicProps {
/** Texto exibido no trigger (ex.: "GC", "Tipo de ligante"). */
label?: string;
/** Conteúdo do balão. */
text: string;
/** Alternativa a `label` para triggers compostos (ícones, etc.). */
children?: ReactNode;
className?: string;
}

export function TipBasic({ label, text, children, className }: TipBasicProps) {
const [open, setOpen] = useState(false);

return (
<span
className={clsx(
"relative inline-flex items-center gap-1 cursor-help",
"border-b border-dotted border-lichen",
className
)}
onMouseEnter={() => setOpen(true)}
onMouseLeave={() => setOpen(false)}
onFocus={() => setOpen(true)}
onBlur={() => setOpen(false)}
tabIndex={0}
data-tipbasic
data-open={open ? "true" : "false"}
>
{children ?? label}
<span
aria-hidden="true"
className={clsx(
"inline-flex items-center justify-center flex-none select-none",
"w-3.5 h-3.5 rounded-full",
"bg-lichen text-parchment",
"font-semibold text-[9px] leading-none"
)}
>
?
</span>
<span
role="tooltip"
className={clsx(
"absolute left-0 bottom-[calc(100%+8px)]",
"min-w-[210px] max-w-[260px]",
"bg-forest-ink text-parchment",
"text-xs leading-normal font-normal",
"px-[11px] py-[9px]",
"rounded-sm",
"pointer-events-none",
"shadow-[0_8px_20px_rgba(0,0,0,0.25)]",
"transition-[opacity,transform,translate] duration-150 ease-out",
open
? "opacity-100 visible translate-y-0"
: "opacity-0 invisible translate-y-1"
)}
>
{text}
</span>
</span>
);
}
