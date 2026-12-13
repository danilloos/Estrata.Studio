import clsx from "clsx";
import type { StatusBadgeStatus } from "@/lib/domain/types";

/**
 * StatusBadge (T-03)
 * Fonte canônica: `DESIGN.md` (componente StatusBadge)
 *
 * Pill com dot colorido + label. 15 status mapeados em 4 tons (categorias):
 * success — estados positivos (6)
 * attention — pendentes/em andamento (3)
 * danger — bloqueios/não conformes (3)
 * neutral — rascunho/planejada/obsoleto (3)
 *
 * Cores via tokens de tailwind.config.ts (success.*, attention.*, danger.*,
 * gray.medium, gray.light) — NENHUMA cor hardcoded aqui.
 */

export type { StatusBadgeStatus };

type Tone = "success" | "attention" | "danger" | "neutral";

interface StatusConfig {
tone: Tone;
label: string;
}

const STATUS_CONFIG: Record<StatusBadgeStatus, StatusConfig> = {
// success — fundo #E7F5E0 / texto #056B28 / dot #1DA613
valido: { tone: "success", label: "Válido" },
liberado: { tone: "success", label: "Liberado" },
conforme: { tone: "success", label: "Conforme" },
sincronizado: { tone: "success", label: "Sincronizado" },
concluida: { tone: "success", label: "Concluída" },
aprovado: { tone: "success", label: "Aprovado" },

// attention — fundo #FCEFDA / texto #8A5417 / dot #C77D11
atencao: { tone: "attention", label: "Atenção" },
pendente: { tone: "attention", label: "Pendente" },
"em-execucao": { tone: "attention", label: "Em execução" },
em_andamento: { tone: "attention", label: "Em andamento" },

// danger — fundo #FBE7E5 / texto #8B241D / dot #B3261E
bloqueado: { tone: "danger", label: "Bloqueado" },
"nao-conforme": { tone: "danger", label: "Não conforme" },
reprovado: { tone: "danger", label: "Reprovado" },

// neutral — fundo #F2F4F3 / texto #6B7280 / dot #6B7280
rascunho: { tone: "neutral", label: "Rascunho" },
planejada: { tone: "neutral", label: "Planejada" },
obsoleto: { tone: "neutral", label: "Obsoleta" },
nao_iniciada: { tone: "neutral", label: "Não iniciada" },
};

const TONE_CLASSES: Record<Tone, { wrapper: string; dot: string }> = {
success: {
wrapper: "bg-status-ok-bg text-status-ok-text",
dot: "bg-status-ok-dot",
},
attention: {
wrapper: "bg-status-warn-bg text-status-warn-text",
dot: "bg-status-warn-dot",
},
danger: {
wrapper: "bg-status-block-bg text-status-block-text",
dot: "bg-status-block-dot",
},
neutral: {
wrapper: "bg-parchment text-lichen",
dot: "bg-lichen",
},
};

export interface StatusBadgeProps {
status: StatusBadgeStatus;
/** Override do label default (pt-BR). Útil para i18n futura. */
label?: string;
className?: string;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
const cfg = STATUS_CONFIG[status];
const tone = TONE_CLASSES[cfg.tone];

return (
<span
className={clsx(
// Estrutura — espelha StatusBadge.dc.html inline styles
"inline-flex items-center gap-[5px]",
"px-2.5 py-1", // 4px 10px
"rounded-badge", // 22px — token Lattice, DS §Forma
"font-semibold text-[11.5px] leading-[1.2]",
"whitespace-nowrap",
// Cores do tom
tone.wrapper,
className
)}
data-status={status}
data-tone={cfg.tone}
>
<span
className={clsx(
"w-1.5 h-1.5 rounded-full", // 6px
tone.dot
)}
aria-hidden="true"
/>
{/* DS §a11y: status nunca só por cor — não conforme ganha glifo ⬡,
legível em P&B (laudo impresso). */}
{cfg.tone === "danger" && (
<span aria-hidden className="leading-none">
⬡
</span>
)}
{label ?? cfg.label}
</span>
);
}

/** Lista canônica dos 15 status — útil para swatches e testes. */
export const ALL_STATUS: StatusBadgeStatus[] = Object.keys(
STATUS_CONFIG
) as StatusBadgeStatus[];

/** Mapa status→tone — útil para outras UIs (ex.: DataTable colorir linhas). */
export function statusTone(status: StatusBadgeStatus): Tone {
return STATUS_CONFIG[status].tone;
}
