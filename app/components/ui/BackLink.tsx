import Link from "next/link";
import { VoltarIcon } from "@/components/icons/acao";

/**
 * BackLink — link "‹ Voltar" padronizado (Task usuário 2026-08-22 #4).
 *
 * Extrai o padrão já repetido em ~28 telas (`<nav aria-label="Voltar">
 * <Link>‹ Label</Link></nav>`, sempre com as mesmas classes) — servidor
 * component puro, sem estado, então nenhuma tela perde a renderização
 * server-side ao adotar.
 */
export interface BackLinkProps {
href: string;
label: string;
className?: string;
}

export function BackLink({ href, label, className }: BackLinkProps) {
return (
<nav className={className ?? "text-app-body text-lichen"} aria-label="Voltar">
<Link href={href} className="inline-flex min-h-11 items-center gap-1.5 lg:min-h-0 hover:text-forest-ink underline-offset-2 hover:underline">
<VoltarIcon width={16} height={16} />
{label}
</Link>
</nav>
);
}
