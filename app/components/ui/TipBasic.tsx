"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
// Posição do balão: padrão ACIMA e alinhado à esquerda. Dentro do corpo rolável de um
// painel (`[data-form-panel-corpo]`) o que passa da borda de cima ou da direita é recortado,
// então ao abrir ele mede o espaço e vira para baixo / para a direita quando não cabe.
const raizRef = useRef<HTMLSpanElement>(null);
const balaoRef = useRef<HTMLSpanElement>(null);
const [abaixo, setAbaixo] = useState(false);
const [pelaDireita, setPelaDireita] = useState(false);

useLayoutEffect(() => {
if (!open) return;
const raiz = raizRef.current;
if (!raiz) return;
const limite = raiz.closest("[data-form-panel-corpo]");
const lim = limite
? limite.getBoundingClientRect()
: ({ top: 0, bottom: window.innerHeight, right: window.innerWidth } as DOMRect);
const t = raiz.getBoundingClientRect();
const b = balaoRef.current?.getBoundingClientRect();
const altura = (b?.height || 80) + 8;
const largura = b?.width || 260;
const acima = t.top - lim.top;
const embaixo = lim.bottom - t.bottom;
setAbaixo(acima < altura && embaixo > acima);
setPelaDireita(t.left + largura > lim.right && t.right - largura >= 0);
}, [open]);

return (
<span
ref={raizRef}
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
"font-semibold text-[12px] leading-none"
)}
>
?
</span>
<span
ref={balaoRef}
role="tooltip"
className={clsx(
"absolute",
pelaDireita ? "right-0" : "left-0",
abaixo ? "top-[calc(100%+8px)]" : "bottom-[calc(100%+8px)]",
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
