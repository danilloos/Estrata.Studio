"use client";

import { useEffect, useId, useState } from "react";
import clsx from "clsx";
import { InlineMath } from "react-katex";
import "katex/dist/katex.min.css";
import type { CalcResultado } from "@/lib/domain/types";
import { FecharIcon } from "@/components/icons/acao";

/**
 * CalcPopover (T-05)
 * Fonte canônica: `DESIGN.md` (componente CalcPopover)
 *
 * Popover de memória-de-cálculo (camada-2 — avançada, abre por clique).
 * Exibe um valor calculado com sublinhado tracejado verde + ícone "ƒ";
 * clique abre card com:
 * - header "MEMÓRIA DE CÁLCULO" + botão "×"
 * - fórmula em monoespaço (fundo cinza claro, texto verde-escuro)
 * - lista de variáveis de entrada (label à esquerda, valor à direita)
 * - badge de norma técnica (omitido se `norm` for vazio)
 *
 * Estado puramente local (`useState`). Fecha por:
 * - clique fora (overlay invisível `position:fixed inset:0`)
 * - botão "×" no canto do card
 * - tecla Escape (a11y extra, não presente no .dc.html)
 *
 * Contrato: props são exatamente `CalcResultado` (definido em
 * `lib/domain/types.ts`), espalhadas direto. Isso elimina a fronteira
 * entre motor de regras (T-14) e UI — qualquer regra retorna algo
 * renderizável por este componente.
 *
 * Cores via tokens: brand-medium (underline), hover-card-alt + brand-dark
 * (badge ƒ), parchment (fórmula bg), graphite/lichen (textos),
 * brand-cool (badge norma). NENHUMA cor hardcoded aqui.
 */
export type CalcPopoverProps = CalcResultado & {
className?: string;
/**
* Versão LaTeX da fórmula (opcional, T-40.B Phase 1).
*
* Quando fornecida e não-vazia, renderiza via KaTeX (`react-katex`
* `<InlineMath>`) em vez do plain text monoespaço atual. Permite
* exibir fórmulas matemáticas ricas (frações, somatórios, gregos).
*
* Source: `FichaSpec.formulas[].formula_tex` no catálogo
* `lib/domain/ficha_catalogo/`. Backward-compatible: quando ausente,
* o popover cai para o `<div className="font-mono">{formula}</div>`
* original (pré-T-40.B).
*/
formulaTex?: string;
};

export function CalcPopover({
value,
formula,
vars,
norm,
formulaTex,
className,
}: CalcPopoverProps) {
const [open, setOpen] = useState(false);
const reactId = useId();
// useId() retorna formato com ":" que pode quebrar seletores CSS — limpamos.
const cardId = `calc-popover-${reactId.replace(/:/g, "")}`;
const hasNorm = Boolean(norm);

// Fecha por Escape quando aberto (a11y extra vs. .dc.html).
useEffect(() => {
if (!open) return;
const handler = (e: KeyboardEvent) => {
if (e.key === "Escape") setOpen(false);
};
window.addEventListener("keydown", handler);
return () => window.removeEventListener("keydown", handler);
}, [open]);

return (
<span
className={clsx("relative inline-flex", className)}
data-calc-popover
data-open={open ? "true" : "false"}
>
{/* Trigger — valor sublinhado tracejado + ícone ƒ */}
<button
type="button"
onClick={() => setOpen((o) => !o)}
aria-expanded={open}
aria-haspopup="dialog"
aria-controls={cardId}
className={clsx(
// Reset de estilos nativos do <button>
"appearance-none bg-transparent p-0",
"[border-top:0] [border-right:0] [border-left:0]",
// Só borda inferior tracejada verde
"border-b border-dashed border-accent-500",
// Layout inline com o texto ao redor
"inline-flex items-baseline gap-1.5 cursor-pointer",
// Herda fonte/cor do contexto (valor aparece como parte do texto)
"[font:inherit] text-inherit",
)}
>
<span className="font-sans font-bold">{value}</span>
<span
aria-hidden="true"
className={clsx(
"inline-flex items-center justify-center flex-none",
"w-4 h-4 rounded-[4px]",
"bg-hover-card-alt text-accent-700",
"font-sans font-bold text-[10px] leading-none",
)}
>
ƒ
</span>
</button>

{/* Overlay + Card — só quando aberto */}
{open && (
<>
{/* Overlay invisível que captura clique-fora */}
<span
aria-hidden="true"
onClick={() => setOpen(false)}
className="fixed inset-0 z-90 cursor-default"
/>

{/* Card de memória de cálculo */}
<div
id={cardId}
role="dialog"
aria-label="Memória de cálculo"
// T-87a: bg-paper + rounded-card + elev-lattice — mesma
// superfície de card do resto do produto, não mais uma sombra
// ad-hoc hardcoded em rgba.
className={clsx(
"absolute left-0 top-[calc(100%+10px)] z-95",
"w-[330px] max-w-[90vw]",
"bg-paper",
"rounded-card",
"elev-lattice",
"p-4",
"font-sans",
)}
>
{/* Header */}
<div className="flex items-center justify-between mb-2.5">
<div className="flex items-center gap-[7px]">
<span
aria-hidden="true"
className={clsx(
"inline-flex items-center justify-center",
"w-5 h-5 rounded-[5px]",
"bg-hover-card-alt text-accent-700",
"font-sans font-bold text-[11px] leading-none",
)}
>
ƒ
</span>
<span className="font-sans font-bold text-xs text-forest-ink uppercase tracking-[0.04em]">
Memória de cálculo
</span>
</div>
<button
type="button"
onClick={() => setOpen(false)}
aria-label="Fechar memória de cálculo"
className={clsx(
"appearance-none bg-transparent p-[2px_6px] cursor-pointer",
"border-0",
"inline-flex items-center justify-center",
"text-lichen font-sans font-bold text-sm leading-none",
"hover:text-forest-ink",
)}
>
<FecharIcon width={16} height={16} />
</button>
</div>

{/* Fórmula — KaTeX quando formulaTex disponível, fallback plain text */}
{formulaTex && formulaTex.trim().length > 0 ? (
<div className="bg-parchment rounded-sm px-3 py-2.5 mb-2.5 text-accent-700 wrap-break-word overflow-x-auto">
<InlineMath math={formulaTex} />
</div>
) : (
<div className="bg-parchment rounded-sm px-3 py-2.5 mb-2.5 font-mono font-semibold text-[13px] leading-normal text-accent-700 wrap-break-word">
{formula}
</div>
)}

{/* Variáveis de entrada */}
<div className="flex flex-col gap-1.5 mb-2.5">
{vars.map((v, i) => (
<div
key={`${v.label}-${i}`}
className={clsx(
"flex items-center justify-between gap-3",
"py-1 border-b border-black/5",
"font-sans text-[12.5px] leading-[1.4] text-forest-ink",
"last:border-b-0",
)}
>
<span className="text-lichen">{v.label}</span>
<span className="font-semibold">{v.value}</span>
</div>
))}
</div>

{/* Badge de norma — só se `norm` presente */}
{hasNorm && (
<div className="flex items-center gap-1.5 pt-2 border-t border-dashed border-black/10">
<span
className={clsx(
"font-sans font-bold text-[10px] leading-none",
"text-parchment bg-chart-teal",
"px-[7px] py-1 rounded-[4px] tracking-[0.03em]",
)}
>
{norm}
</span>
<span className="font-sans text-[11.5px] leading-[1.4] text-lichen">
Norma técnica de referência
</span>
</div>
)}
</div>
</>
)}
</span>
);
}
