import clsx from "clsx";
import type { StatusBadgeStatus } from "@/lib/domain/types";

/**
 * StatusBadge (T-03)
 * Fonte canônica: `DESIGN.md` (componente StatusBadge)
 *
 * Amostra (quadro de 12 px) + palavra, sem fundo colorido. O preenchimento diz a situação
 * mesmo em preto e branco; a palavra diz qual é. 4 tons:
 * success — cheia (provado) · attention — hachura (em andamento)
 * danger — hachura cruzada vermelha (reprovado) · neutral — tracejada (previsto)
 */

export type { StatusBadgeStatus };

type Tone = "success" | "attention" | "danger" | "neutral";

interface StatusConfig {
tone: Tone;
label: string;
}

const STATUS_CONFIG: Record<StatusBadgeStatus, StatusConfig> = {
// success
valido: { tone: "success", label: "Válido" },
liberado: { tone: "success", label: "Liberado" },
conforme: { tone: "success", label: "Conforme" },
sincronizado: { tone: "success", label: "Sincronizado" },
concluida: { tone: "success", label: "Concluída" },
aprovado: { tone: "success", label: "Aprovado" },

// attention
atencao: { tone: "attention", label: "Atenção" },
pendente: { tone: "attention", label: "Pendente" },
"em-execucao": { tone: "attention", label: "Em execução" },
em_andamento: { tone: "attention", label: "Em andamento" },

// danger
bloqueado: { tone: "danger", label: "Bloqueado" },
"nao-conforme": { tone: "danger", label: "Não conforme" },
reprovado: { tone: "danger", label: "Reprovado" },

// neutral
rascunho: { tone: "neutral", label: "Rascunho" },
planejada: { tone: "neutral", label: "Planejada" },
obsoleto: { tone: "neutral", label: "Obsoleta" },
nao_iniciada: { tone: "neutral", label: "Não iniciada" },
};

/** Preenchimento da amostra: cheia = provado, hachura = em andamento, tracejada = só previsto. */
const TONE_CLASSES: Record<Tone, { texto: string; amostra: string }> = {
success: { texto: "text-status-ok-text", amostra: "amostra-provado" },
attention: { texto: "text-status-warn-text", amostra: "amostra-andamento" },
danger: { texto: "text-status-block-text", amostra: "amostra-reprovado" },
neutral: { texto: "text-lichen", amostra: "amostra-estudado" },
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
"inline-flex items-center gap-[7px]",
"font-semibold text-app-label leading-[1.2]",
"whitespace-nowrap",
tone.texto,
className
)}
data-status={status}
data-tone={cfg.tone}
>
<span className={clsx("amostra", tone.amostra)} aria-hidden="true" />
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
