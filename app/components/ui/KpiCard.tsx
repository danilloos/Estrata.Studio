import clsx from "clsx";
import { KpiValorAnimado } from "@/components/ui/KpiValorAnimado";

/**
 * KpiCard (T-06)
 * Fonte canônica: `DESIGN.md` (KPIs)
 * (Home / Dashboard executivo — 4 KPIs).
 *
 * Card branco, borda sutil, radius 10px, padding 18px. Estrutura:
 * label uppercase 11px cinza-medium
 * valor Bold 28px (graphite) + unidade opcional
 * indicador de tendência colorido ("vs. mês anterior")
 *
 * Tokens: status-ok-dot (positivo) / status-block-dot (negativo) / lichen
 * (neutro). NENHUMA cor hardcoded.
 *
 * Não tem estado — é apresentação. Estado de loading viria por `value`
 * indefinido (mostra "—").
 */
export interface KpiTendencia {
/** Direção da seta. */
direcao: "up" | "down" | "flat";
/** Texto do delta (ex.: "+12%", "-3%", "0%"). */
delta: string;
/** Descrição auxiliar, default "vs. mês anterior". */
comparacao?: string;
/**
* Se a tendência é positiva (verde). Default: up→true, down→false,
* flat→null (cinza). Override explícito permite semântica invertida
* (ex.: "taxa de NC subiu" é ruim mesmo com `direcao=up`).
*/
positiva?: boolean;
}

export interface KpiCardProps {
/** Label uppercase, ex.: "Massa produzida". */
label: string;
/** Valor grande, ex.: "1.245" — formatado pt-BR pelo caller. */
value: string | number;
/** Unidade opcional, ex.: "t", "%", "kg". */
unidade?: string;
/** Indicador de tendência opcional. */
tendencia?: KpiTendencia;
/**
 * `sm` encolhe padding e o valor (T-153) — usado quando muitos indicadores
 * dividem uma faixa horizontal e o card de 18px/28px ocuparia a tela toda.
 * Default `md` preserva o card canônico do DS §3.
 */
size?: "sm" | "md";
/**
 * Valor numérico cru do mesmo indicador (T-159 fatia 4). Presente = o card
 * "assenta": o valor faz count-up até ele e a régua de tendência desenha
 * depois. Ausente = card estático, como sempre foi — a assinatura inteira
 * mora nesta prop e cai removendo-a. Fica de fora quando o valor não é um
 * número contável (ex.: "3 de 12 avaliados", "—").
 */
valorAnimado?: number;
className?: string;
}

/** Resolve classes de cor da tendência a partir da semântica. */
function corTendencia(t: KpiTendencia): string {
const positiva = t.positiva ?? (t.direcao === "up" ? true : t.direcao === "down" ? false : null);
if (positiva === null) return "text-lichen";
return positiva ? "text-accent-500" : "text-status-block-dot";
}

/** Seta unicode (sem dependência de libs de ícone). */
function setaTendencia(direcao: KpiTendencia["direcao"]): string {
if (direcao === "up") return "▲";
if (direcao === "down") return "▼";
return "▶";
}

export function KpiCard({
label,
value,
unidade,
tendencia,
size = "md",
valorAnimado,
className,
}: KpiCardProps) {
const compacto = size === "sm";
const assenta = valorAnimado !== undefined;
return (
<div
// T-87a: bg-paper/rounded-card/elev-lattice — tokens Studio, não os
// valores herdados via compat (rounded-lg do Tailwind default é 10px,
// a DS pede o raio de card 14px).
className={clsx(
"bg-paper rounded-card elev-lattice",
compacto ? "px-3 py-2.5" : "p-[18px]",
"flex flex-col gap-1",
className
)}
data-size={size}
data-kpi-card
data-label={label}
>
<p className="text-app-label uppercase text-lichen tracking-[0.06em]">
{label}
</p>
<div className="flex items-baseline gap-1.5">
<span
// DS §Componentes: "valor Space Grotesk" — mesma família da marca.
className={clsx(
"font-display font-medium leading-tight text-forest-ink tnum",
compacto ? "text-[19px]" : "text-[28px]"
)}
data-value
>
{assenta ? <KpiValorAnimado ate={valorAnimado} final={String(value)} /> : value}
</span>
{unidade && (
<span className="text-app-body text-lichen font-regular">
{unidade}
</span>
)}
</div>
{tendencia && (
<p
className={clsx(
"text-app-label font-regular flex items-center gap-1",
corTendencia(tendencia),
assenta && "animate-regua-enter"
)}
data-tendencia={tendencia.direcao}
>
<span aria-hidden="true" className="text-[9px]">
{setaTendencia(tendencia.direcao)}
</span>
<span className="font-semibold">{tendencia.delta}</span>
<span className="text-lichen">
{tendencia.comparacao ?? "vs. mês anterior"}
</span>
</p>
)}
</div>
);
}
