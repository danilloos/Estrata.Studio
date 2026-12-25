"use client";

import { type ReactNode, type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { EmptyState } from "./EmptyState";

/**
 * DataTable (T-06)
 * Fonte canônica: `DESIGN.md` (componentes)
 * (NF-e listagem), §6 (Usinagem), §11 (Ensaios), §13 (Admin).
 *
 * Tabela com linhas clicáveis (botão inteiro): hover `#F8FBF6`
 * (bg-hover-row), coluna de seta `›` à direita quando `onRowClick`
 * está presente. Header uppercase 11px cinza-medium. Bordas sutis
 * entre linhas.
 *
 * Genérico sobre `Row` (cada chamador tipa com seu modelo). Cell
 * rendering: passe `accessor(row) => ReactNode` para texto simples,
 * ou `render(row) => ReactNode` para conteúdo complexo (badges,
 * CalcPopover). Sem magic field-access — explícito é melhor.
 *
 * Acessibilidade: quando a linha é clicável, recebe `role="button"`,
 * `tabIndex={0}`, e Enter/Space dispara `onRowClick`. Setas do
 * teclado para navegação vertical fica como follow-up (T-08+).
 *
 * Estado vazio: mensagem amigável centralizada, com colSpan correto.
 */
export interface DataTableColumn<Row> {
/** Chave única da coluna (usada em React key). */
key: string;
/**
* Header visível (uppercase 11px). Aceita `ReactNode` para permitir
* `TipBasic`/ícones inline (ex.: coluna "%RAP" com tooltip explicativo
* na listagem de Usinagem T-15). Strings continuam funcionando.
*/
header: ReactNode;
/** Largura fixa opcional (CSS width). */
width?: string;
/** Render custom para a célula (badges, popovers, etc.). */
render?: (row: Row) => ReactNode;
/** Accessor simples — alternativa a `render` para texto/número. */
accessor?: (row: Row) => ReactNode;
/** Alinhamento. Default: left. */
align?: "left" | "right" | "center";
}

export interface DataTableProps<Row> {
columns: DataTableColumn<Row>[];
rows: Row[];
/** Função estável que retorna a chave única de cada row (React key). */
rowKey: (row: Row) => string;
/** Se presente, linhas viram botão clicável + coluna de seta `›`. */
onRowClick?: (row: Row) => void;
/** Mensagem quando rows.length === 0. */
emptyMessage?: string;
className?: string;
/**
* Forward explícito — `data-testid` passado direto como prop era
* silenciosamente descartado (mesmo bug latente do FormPanel, pego no
* passe T-98 item 4).
*/
testId?: string;
/** Nome da região que rola de lado (leitor de tela). Padrão genérico; passe um nome da tela quando houver. */
ariaLabel?: string;
}

/** Faixa que escurece a borda da área que rola, enquanto há mais colunas para aquele lado. Sem animação. */
const SINAL = "pointer-events-none absolute inset-y-0 z-10 w-6 from-forest-ink/20 to-transparent";

export function DataTable<Row>({
columns,
rows,
rowKey,
onRowClick,
emptyMessage = "Nenhum registro.",
className,
testId,
ariaLabel = "Tabela com rolagem lateral",
}: DataTableProps<Row>) {
const clickable = Boolean(onRowClick);
const area = useRef<HTMLDivElement>(null);
const [mais, setMais] = useState({ esquerda: false, direita: false });

// Há mais colunas para o lado? Mede ao montar, ao rolar e quando a área muda de tamanho.
const medir = useCallback(() => {
const el = area.current;
if (!el) return;
const esquerda = el.scrollLeft > 1;
const direita = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
setMais((a) => (a.esquerda === esquerda && a.direita === direita ? a : { esquerda, direita }));
}, []);
useEffect(() => {
medir();
const el = area.current;
if (!el || typeof ResizeObserver === "undefined") return;
const ro = new ResizeObserver(medir);
ro.observe(el);
return () => ro.disconnect();
}, [medir, rows.length, columns.length]);

function handleKeyDown(e: KeyboardEvent<HTMLTableRowElement>, row: Row) {
if (!onRowClick) return;
if (e.key === "Enter" || e.key === " ") {
e.preventDefault();
onRowClick(row);
}
}

return (
<div
// T-87a (rebranding): bg-paper (não bg-white literal) + borda REAL de
// 1px (não elev-lattice) — DS §Forma trata tabela/grade como DADO, não
// card ("a linha é informação, não decoração").
className={clsx("bg-paper rounded-card overflow-hidden data-border", className)}
data-data-table
data-testid={testId}
>
{/* T-65: tabela rola horizontalmente em telas estreitas — min-w mantém
as colunas legíveis (comprimir em 375px espremeria o conteúdo). Os
sinais nas bordas avisam que há mais colunas para o lado e somem no
fim da rolagem; a área é uma região com foco de teclado e nome. */}
<div className="relative">
{mais.esquerda && (
<div aria-hidden="true" data-testid="tabela-mais-esquerda" className={clsx(SINAL, "left-0 bg-linear-to-r")} />
)}
{mais.direita && (
<div aria-hidden="true" data-testid="tabela-mais-direita" className={clsx(SINAL, "right-0 bg-linear-to-l")} />
)}
<div
ref={area}
onScroll={medir}
role="region"
aria-label={ariaLabel}
tabIndex={0}
className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-forest-ink"
>
<table className="w-full min-w-[560px] border-collapse">
<thead>
{/* DS §Listagem densa: "cabeçalho Forest Ink, texto parchment". */}
<tr className="bg-forest-ink">
{columns.map((col) => (
<th
key={col.key}
scope="col"
style={col.width ? { width: col.width } : undefined}
className={clsx(
"px-4 py-2.5",
"text-app-label uppercase text-parchment tracking-[0.06em] font-semibold",
col.align === "right" && "text-right",
col.align === "center" && "text-center",
col.align !== "right" && col.align !== "center" && "text-left"
)}
>
{col.header}
</th>
))}
{clickable && (
<th
scope="col"
aria-label="Abrir detalhe"
className="w-10 px-2"
/>
)}
</tr>
</thead>
<tbody>
{rows.length === 0 ? (
<tr>
<td
colSpan={columns.length + (clickable ? 1 : 0)}
className="p-0"
data-empty
>
<EmptyState titulo={emptyMessage} />
</td>
</tr>
) : (
rows.map((row, i) => (
<tr
key={rowKey(row)}
onClick={clickable ? () => onRowClick?.(row) : undefined}
onKeyDown={
clickable ? (e) => handleKeyDown(e, row) : undefined
}
tabIndex={clickable ? 0 : undefined}
role={clickable ? "button" : undefined}
className={clsx(
"border-b border-subtle last:border-b-0",
"transition-colors duration-100",
// DS §Listagem densa: zebra sutil rgba(0,31,31,.02).
i % 2 === 1 && "bg-[rgba(0,31,31,0.02)]",
clickable &&
"hover:bg-hover-row cursor-pointer focus:outline-hidden focus:bg-hover-row"
)}
data-row-key={rowKey(row)}
>
{columns.map((col) => (
<td
key={col.key}
className={clsx(
"px-4 py-3 text-app-body text-forest-ink tnum",
col.align === "right" && "text-right",
col.align === "center" && "text-center"
)}
>
{col.render
? col.render(row)
: col.accessor
? col.accessor(row)
: null}
</td>
))}
{clickable && (
<td
className="px-2 text-right text-lichen text-lg select-none"
aria-hidden="true"
>
›
</td>
)}
</tr>
))
)}
</tbody>
</table>
</div>
</div>
</div>
);
}
