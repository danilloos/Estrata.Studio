import type { HomeCadeiaEtapa as ChainStep } from "@/lib/home/schema";

/**
 * Cadeia de rastreabilidade — 5 estágios do fluxo do produto
 * (NF-e → Dosagem → Usinagem → Aplicação → Ensaios).
 *
 * Cada estágio: badge 44px `rounded-[10px]` numa cor distinta da camada
 * de dado (`chart.*`, DS §Paleta — multicor categórico, não gradiente
 * monocromático). Conectores: linha tracejada no acento ciano, 22px×2px
 * entre passos.
 *
 * Ref visual: `PaviCycle.dc.html` linhas 156-175.
 */
export function RastreabilidadeChain({ steps }: { steps: ChainStep[] }) {
return (
<section
data-chain
className="bg-paper border border-subtle rounded-lg p-5"
aria-label="Cadeia de rastreabilidade"
>
<h2 className="font-bold text-[15px] text-forest-ink mb-4">
Cadeia de rastreabilidade — fluxo do produto
</h2>
{/* T-65: em telas estreitas a cadeia rola horizontalmente (timeline) —
min-w-max impede que os labels nowrap comprimam e estourem a página. */}
<div className="overflow-x-auto">
<div className="flex items-center gap-0 min-w-max px-0.5">
{steps.map((step) => (
<div
key={step.icon}
className="flex items-center flex-1"
data-chain-step={step.icon}
>
<div className="flex flex-col items-center gap-2 flex-1 min-w-0">
<div
// step.bg é `var(--chart-*)` (canais) — rgb(var(...)) resolve
// a cor real; nenhum hex chega até aqui.
className="w-11 h-11 rounded-[10px] flex items-center justify-center font-bold text-[15px] text-parchment"
style={{ backgroundColor: `rgb(${step.bg})` }}
data-chain-icon
aria-hidden
>
{step.icon}
</div>
<div
className="font-semibold text-[11.5px] text-forest-ink text-center whitespace-nowrap"
data-chain-label
>
{step.label}
</div>
<div
className="text-[11px] text-lichen text-center whitespace-nowrap"
data-chain-sub
>
{step.sub}
</div>
</div>
{step.hasArrow && (
<div
className="w-[22px] h-[2px] flex-none mb-[26px]"
style={{
backgroundImage:
"repeating-linear-gradient(90deg, rgb(var(--chart-cyan)) 0, rgb(var(--chart-cyan)) 5px, transparent 5px, transparent 9px)",
}}
data-chain-arrow
aria-hidden
/>
)}
</div>
))}
</div>
</div>
</section>
);
}
