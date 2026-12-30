import Link from "next/link";
import type { HomeShortcut } from "@/lib/home/schema";

/**
 * Atalhos da Home — grid 4×1 de cards clicáveis.
 *
 * Cada atalho: ícone 36px `rounded-lg` em `bg-section-chain` (T-89 — pastel
 * de seção, não hex cru) `text-forest-ink`, label 13.5px bold, desc 11.5px
 * lichen. Hover: borda verde + sombra suave verde.
 *
 * Ref visual: `PaviCycle.dc.html` linhas 193-202.
 */
export function AtalhosGrid({ items }: { items: HomeShortcut[] }) {
if (items.length === 0) return null;
return (
<section data-atalhos aria-label="Atalhos">
<h2 className="font-bold text-[15px] text-forest-ink mb-3">Atalhos</h2>
{/* T-65: 2 colunas em mobile, 4 a partir de lg */}
<div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
{items.map((s) => (
<Link
key={s.label}
href={s.href}
data-atalho={s.label}
className="block cursor-pointer bg-paper border border-subtle rounded-lg p-[18px] flex flex-col gap-2.5 hover:border-forest-ink hover:elev-lattice transition-colors"
>
<span
className="w-9 h-9 rounded-lg bg-section-chain text-forest-ink flex items-center justify-center font-bold text-[15px]"
aria-hidden
>
{s.icon}
</span>
<span className="font-bold text-[13.5px] text-forest-ink">
{s.label}
</span>
<span className="text-[12px] text-lichen">{s.desc}</span>
</Link>
))}
</div>
</section>
);
}
