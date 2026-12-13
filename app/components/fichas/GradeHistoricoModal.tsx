"use client";

/**
 * GradeHistoricoModal — timeline de versões da ficha (T-40.B Phase 2c).
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.5
 * (action bar → "Ver histórico").
 *
 * **Acessibilidade:**
 * - Role `dialog` + `aria-modal="true"` + `aria-labelledby`.
 * - Focus trap: foco fica preso dentro do modal (Tab/Shift+Tab ciclado).
 * - Escape fecha. Click no backdrop fecha. Botão "Fechar" fecha.
 * - Initial focus no botão fechar (ação primária de saída).
 *
 * **Layout:**
 * - Header: título "Histórico de versões" + contador + botão fechar (X).
 * - Lista scrollável de itens (uma por versão, ordenada v mais recente → mais antiga).
 * - Cada item: `<v> · <alterado_por> · <datahora> · <motivo?>` + toggle
 * "Ver alterações" para expandir diff mínimo (chaves alteradas em
 * atributos/resultado_bruto/resultado_calc).
 * - Empty state quando `versoes.length === 0`.
 *
 * **Diff mínimo:** apenas nomes de campos alterados (não diff visual de valores)
 * para evitar complexidade de deep-diff nesta fase (deferred — ver plano slice 6).
 *
 * **T-40.B Phase 2c (2026-08-05).**
 */

import {
useCallback,
useEffect,
useMemo,
useRef,
useState,
type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import clsx from "clsx";
import { autorDaVersao } from "@/lib/ficha/versao";
import type { FichaVersaoRow } from "@/lib/ficha/schema";
import { formatTimestamp } from "@/lib/domain/format";

export interface GradeHistoricoModalProps {
readonly versoes: readonly FichaVersaoRow[];
readonly isOpen: boolean;
readonly onClose: () => void;
readonly className?: string;
}

interface DiffEntry {
readonly bucket: "atributos" | "resultado_bruto" | "resultado_calc";
readonly keys: readonly string[];
}

/**
 * Computa diff mínimo (chaves alteradas) entre duas versões consecutivas.
 *
 * Estratégia: union das chaves, compara com `Object.is`. Retorna apenas
 * keys que mudaram (valor diferente ou adicionada/removida). Quando
 * `prev` é null (versão inicial), todas as chaves de `curr` são "novas".
 */
function computeDiff(
prev: Record<string, unknown> | null,
curr: Record<string, unknown> | null
): readonly string[] {
if (!curr) return [];
if (!prev) return Object.keys(curr).sort();
const allKeys = new Set([...Object.keys(prev), ...Object.keys(curr)]);
const changed: string[] = [];
for (const k of allKeys) {
const inPrev = k in prev;
const inCurr = k in curr;
if (inPrev && !inCurr) {
changed.push(k);
} else if (!inPrev && inCurr) {
changed.push(k);
} else if (!Object.is(prev[k], curr[k])) {
changed.push(k);
}
}
return changed.sort();
}

/**
 * Versões chegam em ordem ascendente (v1, v2, v3...). Para diff, comparamos
 * cada versão com a anterior; a v1 não tem anterior → todos os campos são "novos".
 */
function buildDiffForVersion(
versao: FichaVersaoRow,
prevVersao: FichaVersaoRow | null
): readonly DiffEntry[] {
const entries: DiffEntry[] = [];
const attrs = computeDiff(
prevVersao?.atributos ?? null,
versao.atributos ?? null
);
if (attrs.length > 0) entries.push({ bucket: "atributos", keys: attrs });
const bruto = computeDiff(
prevVersao?.resultado_bruto ?? null,
versao.resultado_bruto ?? null
);
if (bruto.length > 0)
entries.push({ bucket: "resultado_bruto", keys: bruto });
// resultado_calc pode ser null em versões muito antigas.
const calc = computeDiff(
prevVersao?.resultado_calc ?? null,
versao.resultado_calc ?? null
);
if (calc.length > 0) entries.push({ bucket: "resultado_calc", keys: calc });
return entries;
}

const BUCKET_LABEL: Record<DiffEntry["bucket"], string> = {
atributos: "Atributos",
resultado_bruto: "Resultado bruto",
resultado_calc: "Resultado calculado",
};

export function GradeHistoricoModal({
versoes,
isOpen,
onClose,
className,
}: GradeHistoricoModalProps) {
const dialogRef = useRef<HTMLDivElement | null>(null);
const closeButtonRef = useRef<HTMLButtonElement | null>(null);
// Item atualmente expandido (null = nenhum; chave = versao.id).
const [expandedId, setExpandedId] = useState<string | null>(null);

// Ordenação: versões mais recentes primeiro (reverse do array).
const sortedVersoes = useMemo(
() => [...versoes].sort((a, b) => b.versao - a.versao),
[versoes]
);

// Diffs pré-computados (por versão, comparado com a versão anterior em `versoes`).
const diffs = useMemo(() => {
const map = new Map<string, readonly DiffEntry[]>();
// Array original em ordem ascendente para que possamos achar o "anterior".
const byVersaoAsc = [...versoes].sort((a, b) => a.versao - b.versao);
for (let i = 0; i < byVersaoAsc.length; i++) {
const curr = byVersaoAsc[i];
const prev = i > 0 ? byVersaoAsc[i - 1] : null;
map.set(curr.id, buildDiffForVersion(curr, prev));
}
return map;
}, [versoes]);

// Escape fecha modal.
const handleKeyDown = useCallback(
(e: ReactKeyboardEvent<HTMLDivElement>) => {
if (e.key === "Escape") {
e.preventDefault();
e.stopPropagation();
onClose();
return;
}
if (e.key === "Tab") {
// Focus trap simples — ciclita entre os focusables dentro do modal.
const dialog = dialogRef.current;
if (!dialog) return;
const focusables = dialog.querySelectorAll<HTMLElement>(
'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
);
if (focusables.length === 0) return;
const first = focusables[0];
const last = focusables[focusables.length - 1];
if (e.shiftKey && document.activeElement === first) {
e.preventDefault();
last.focus();
} else if (!e.shiftKey && document.activeElement === last) {
e.preventDefault();
first.focus();
}
}
},
[onClose]
);

// Initial focus + lock body scroll enquanto modal está aberto.
useEffect(() => {
if (!isOpen) return;
const prevActive = document.activeElement as HTMLElement | null;
// Initial focus no botão fechar.
const t = window.setTimeout(() => {
closeButtonRef.current?.focus();
}, 0);
// Body scroll lock.
const prevOverflow = document.body.style.overflow;
document.body.style.overflow = "hidden";
return () => {
window.clearTimeout(t);
document.body.style.overflow = prevOverflow;
prevActive?.focus?.();
};
}, [isOpen]);

if (!isOpen) return null;

const hasVersoes = sortedVersoes.length > 0;

return (
<div
className="fixed inset-0 z-50 flex items-center justify-center p-4"
data-testid="grade-historico-overlay"
data-grade-historico-modal={isOpen ? "open" : "closed"}
onMouseDown={(e) => {
// backdrop click fecha apenas quando o click foi no overlay (não num filho).
if (e.target === e.currentTarget) onClose();
}}
>
{/* Backdrop */}
<div
className="absolute inset-0 bg-forest-ink/50"
aria-hidden="true"
data-testid="grade-historico-backdrop"
/>

{/* Dialog */}
<div
ref={dialogRef}
role="dialog"
aria-modal="true"
aria-labelledby="grade-historico-title"
className={clsx(
"relative bg-paper rounded-lg shadow-xl",
"w-full max-w-2xl max-h-[80vh] flex flex-col",
className
)}
data-testid="grade-historico-dialog"
onKeyDown={handleKeyDown}
>
{/* Header */}
<header
className="flex items-center justify-between gap-3 p-4 border-b border-parchment"
data-testid="grade-historico-header"
>
<div className="flex items-baseline gap-3 min-w-0">
<h2
id="grade-historico-title"
className="text-body-md font-semibold text-forest-ink truncate"
>
Histórico de versões
</h2>
{hasVersoes && (
<span
className="text-app-label text-lichen font-mono flex-shrink-0"
data-testid="grade-historico-count"
>
{sortedVersoes.length}{" "}
{sortedVersoes.length === 1 ? "versão" : "versões"}
</span>
)}
</div>
<button
ref={closeButtonRef}
type="button"
onClick={onClose}
aria-label="Fechar histórico"
className={clsx(
"p-1.5 rounded-md text-forest-ink/70",
"hover:bg-parchment hover:text-forest-ink",
"transition-colors duration-100",
"focus:outline-none focus:ring-2 /40"
)}
data-testid="grade-historico-close"
>
<svg
xmlns="http://www.w3.org/2000/svg"
viewBox="0 0 20 20"
fill="currentColor"
className="w-5 h-5"
aria-hidden="true"
>
<path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
</svg>
</button>
</header>

{/* Body — lista de versões (scrollável) */}
<div
className="flex-1 overflow-y-auto p-2"
data-testid="grade-historico-body"
>
{!hasVersoes ? (
<p
className="p-6 text-center text-app-body text-lichen"
data-testid="grade-historico-empty"
>
Sem versões registradas para esta ficha.
</p>
) : (
<ul
className="flex flex-col gap-1"
data-testid="grade-historico-list"
>
{sortedVersoes.map((v) => {
const diffEntries = diffs.get(v.id) ?? [];
const isExpanded = expandedId === v.id;
const hasDiff = diffEntries.length > 0;
return (
<li
key={v.id}
className="rounded-md border border-parchment hover:border-lichen/60 transition-colors duration-100"
data-testid="grade-historico-item"
data-versao={v.versao}
data-expanded={isExpanded ? "true" : undefined}
>
<div className="flex items-center justify-between gap-2 p-2.5">
<div className="flex items-baseline gap-2 flex-wrap min-w-0">
<span
className="font-mono text-app-label font-semibold text-forest-ink flex-shrink-0"
data-historico-item-versao
>
v{v.versao}
</span>
<span
className="text-app-label text-forest-ink/80 truncate"
data-historico-item-autor
>
{autorDaVersao(v)}
</span>
<span className="text-app-label text-lichen">·</span>
<span
className="text-app-label text-lichen"
data-historico-item-data
>
{formatTimestamp(v.alterado_em)}
</span>
{v.motivo && (
<>
<span className="text-app-label text-lichen">
·
</span>
<span
className="text-app-label text-forest-ink/80 italic truncate"
data-historico-item-motivo
title={v.motivo}
>
“{v.motivo}”
</span>
</>
)}
</div>
{hasDiff && (
<button
type="button"
onClick={() =>
setExpandedId(isExpanded ? null : v.id)
}
aria-expanded={isExpanded}
aria-controls={`historico-diff-${v.id}`}
className="text-app-label text-forest-ink hover:underline flex-shrink-0"
data-testid="grade-historico-toggle"
>
{isExpanded ? "Ocultar" : "Ver alterações"}
</button>
)}
</div>
{isExpanded && hasDiff && (
<div
id={`historico-diff-${v.id}`}
className="px-3 pb-3 pt-1 border-t border-parchment/60 bg-parchment/20"
data-testid="grade-historico-diff"
>
<dl className="flex flex-col gap-1.5">
{diffEntries.map((entry) => (
<div
key={entry.bucket}
className="flex flex-col gap-0.5"
>
<dt
className="text-app-label font-semibold text-forest-ink/80"
data-diff-bucket={entry.bucket}
>
{BUCKET_LABEL[entry.bucket]}
</dt>
<dd className="ml-3 flex flex-wrap gap-1">
{entry.keys.map((k) => (
<code
key={k}
className="px-1.5 py-0.5 rounded bg-paper border border-parchment text-app-label font-mono text-forest-ink"
data-diff-key={k}
>
{k}
</code>
))}
</dd>
</div>
))}
</dl>
</div>
)}
</li>
);
})}
</ul>
)}
</div>

{/* Footer */}
<footer
className="flex justify-end p-3 border-t border-parchment"
data-testid="grade-historico-footer"
>
<button
type="button"
onClick={onClose}
className={clsx(
"px-4 py-1.5 rounded-md",
"bg-parchment text-forest-ink font-semibold text-app-body",
"hover:bg-parchment/80 transition-colors duration-100",
"focus:outline-none focus:ring-2 /40"
)}
data-testid="grade-historico-footer-close"
>
Fechar
</button>
</footer>
</div>
</div>
);
}
