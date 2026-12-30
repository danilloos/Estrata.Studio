"use client";

/**
 * GradeTableReplicates — renderiza tabela N CPs × M leituras para Marshall etc.
 *
 * Sub-componente de GradeFicha (T-40.B Phase 2a) que substitui o placeholder
 * "Tipo complexo" para campos `tipo === "table_replicates"`.
 *
 * **Layout:**
 * - 1ª coluna (sticky): rótulo da leitura ("Estabilidade", "Fluxo", "Massa AR", etc.)
 * - Colunas 2..N+1: um input por (CP × leitura) + fill handle (canto)
 * - Última coluna: média calculada (read-only) ou desvio, dependendo do tipo
 *
 * **Integração:**
 * - Recebe `campo.tableConfig.cols` como lista de CPs (cp1, cp2, cp3).
 * - Recebe `campo.tableConfig.rows` como lista de leituras (estabilidade, fluxo, etc).
 * - Estado: objeto `{ values: { cp1: { estabilidade: 12.3, ... }, ... } }`.
 * - Atualiza via `onChange(col, row, newValue)`.
 *
 * **Média live:** calculada inline no render (sem reusar projection layer —
 * dados aqui são o source-of-truth UI antes do debounce persistir; projection
 * layer roda server-side após autosave).
 *
 * **Fill handle UX:**
 * - Horizontal drag entre CPs (mesma leitura) copia o valor origem
 * - Overlay destaca as células destino
 *
 * **Princípios spec §6.5:** sticky headers + primeira coluna sticky + fill handle.
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.3.
 */

import { clsx } from "clsx";
import { useCallback } from "react";
import type { Campo, TableConfig } from "@/lib/domain/ficha_catalogo/_types";
import { NumeroInput } from "./NumeroInput";
import { limitesDaCelula } from "@/lib/domain/ficha_catalogo/_faixas";
import { rotuloDaLinha } from "@/lib/domain/ficha_catalogo/_rotulos";
import { FE09_PENEIRAS } from "@/lib/domain/ficha_catalogo/FE09_granulometria_agregados";
import {
useFillHandle,
cellsInRange,
type CellPos,
type FillPattern,
} from "@/lib/hooks/useFillHandle";

// ----------------------------------------------------------------------------
// Labels humanas para leituras (tableConfig.rows)
// ----------------------------------------------------------------------------

const LEITURA_LABELS: Readonly<Record<string, string>> = {
estabilidade: "Estabilidade (kN)",
fluxo: "Fluxo (mm)",
massa_ar: "Massa no ar (g)",
massa_submersa: "Massa imersa (g)",
espessura_mm: "Espessura média (mm)",
fator_f: "Fator f (Tab. A1)",
A: "A — amostra seca (g)",
B: "B — picnômetro + água (g)",
C: "C — picnômetro + amostra + água (g)",
A_sss: "A_sss — superfície seca (g)",
};

// T-232 FE09: peneira com a abertura em mm (série de peneiras da FE09).
const PENEIRA_FE09_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
FE09_PENEIRAS.map((p) => [p.row, `${p.rotulo} (${p.mm.toLocaleString("pt-BR")} mm)`])
);

function leituraLabel(rowCode: string, tc?: TableConfig): string {
return tc?.rowLabels?.[rowCode] ?? LEITURA_LABELS[rowCode] ?? PENEIRA_FE09_LABELS[rowCode] ?? rotuloDaLinha(tc, rowCode);
}

const COL_LABELS: Readonly<Record<string, string>> = {
cp1: "CP1",
cp2: "CP2",
cp3: "CP3",
cp4: "CP4",
det1: "Det. 1",
det2: "Det. 2",
det3: "Det. 3",
retido_g: "Retido acum. (g)",
fx_min: "Faixa mín. (%)",
fx_max: "Faixa máx. (%)",
};

function colLabel(colCode: string, tc?: TableConfig): string {
return tc?.colLabels?.[colCode] ?? COL_LABELS[colCode] ?? colCode.toUpperCase();
}

// ----------------------------------------------------------------------------
// Props
// ----------------------------------------------------------------------------

export interface GradeTableReplicatesProps {
/** Campo spec com tipo `table_replicates` + tableConfig definido. */
readonly campo: Campo;
/** Valor atual (nested shape). */
readonly value: unknown;
/** Severidade pior de validação. */
readonly severidade: "erro" | "alerta" | "info" | null;
/** True quando ficha está somente-leitura. */
readonly isReadOnly: boolean;
/** Callback quando uma célula muda. */
readonly onChange: (col: string, row: string, newValue: number | null) => void;
/** Callback quando fill handle aplica valores a múltiplas células. */
readonly onFillApply?: (
updates: ReadonlyArray<readonly [string, string, number | null]>
) => void;
/**
* Padrão do fill handle (copy/series). Default `"copy"`.
*
* **T-40.B Phase 2b (2026-08-04).**
*/
readonly defaultPattern?: FillPattern;
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function readValuesMap(
value: unknown
): Record<string, Record<string, number | null>> {
if (typeof value !== "object" || value === null) return {};
const outer = value as { values?: unknown };
const inner = outer.values;
if (typeof inner !== "object" || inner === null) return {};
return inner as Record<string, Record<string, number | null>>;
}


/**
 * Calcula média dos valores não-null de um row (leitura específica).
 * Retorna null se algum CP tem valor null (propagação esperada pelas fórmulas).
 */
function computeMean(
cols: readonly string[],
valuesMap: Record<string, Record<string, number | null>>,
row: string
): number | null {
const vals = cols.map((c) => valuesMap[c]?.[row] ?? null);
if (vals.some((v) => v === null)) return null;
const sum = vals.reduce<number>((acc, v) => acc + (v as number), 0);
return sum / vals.length;
}

// ----------------------------------------------------------------------------
// Componente
// ----------------------------------------------------------------------------

export function GradeTableReplicates({
campo,
value,
severidade,
isReadOnly,
onChange,
onFillApply,
defaultPattern = "copy",
}: GradeTableReplicatesProps) {
const tc = campo.tableConfig as TableConfig | undefined;
const cols = tc?.cols ?? [];
const rows = tc?.rows ?? [];
const semMedia = tc?.semMedia === true;
const valuesMap = readValuesMap(value);

// Fill handle: grid 2D (rows × cols). Horizontal copy entre CPs.
const handleFill = useCallback(
(from: CellPos, to: CellPos, pattern: FillPattern) => {
if (!onFillApply) return;
const sourceCol = cols[from.col];
const sourceRow = rows[from.row];
if (!sourceCol || !sourceRow) return;
const sourceVal = valuesMap[sourceCol]?.[sourceRow] ?? null;
// Horizontal: copia para CPs vizinhos na mesma leitura.
const updates: Array<[string, string, number | null]> = [];
const minC = Math.min(from.col, to.col);
const maxC = Math.max(from.col, to.col);
for (let c = minC; c <= maxC; c++) {
if (c === from.col) continue; // origem não muda
const targetCol = cols[c];
if (!targetCol) continue;
let v: number | null = sourceVal;
if (pattern === "series" && typeof sourceVal === "number") {
v = sourceVal + (c - from.col);
}
updates.push([targetCol, sourceRow, v]);
}
if (updates.length > 0) onFillApply(updates);
},
[cols, rows, valuesMap, onFillApply]
);

const fh = useFillHandle({
gridRows: rows.length,
gridCols: cols.length,
onFill: handleFill,
defaultPattern,
});

// Células destacadas (overlay)
const highlighted = new Set<string>();
if (fh.previewRange) {
for (const cell of cellsInRange(fh.previewRange)) {
const colCode = cols[cell.col];
const rowCode = rows[cell.row];
if (
colCode &&
rowCode &&
!(cell.row === fh.previewRange.from.row && cell.col === fh.previewRange.from.col)
) {
highlighted.add(`${colCode}__${rowCode}`);
}
}
}

return (
<div
className="my-2 rounded border border-subtle bg-paper overflow-hidden"
data-testid={`grade-table-replicates-${campo.name}`}
data-tipo="table_replicates"
>
<div className="px-3 py-2 bg-parchment/30 border-b border-subtle text-[13px] font-semibold text-forest-ink">
{campo.label}
</div>
<table className="w-full border-collapse text-[13px]">
<thead className="sticky top-0 z-10 bg-paper">
<tr className="border-b border-subtle">
<th
scope="col"
className="sticky left-0 z-20 bg-paper px-3 py-2 text-left font-semibold text-forest-ink border-r border-subtle"
>
Leitura
</th>
{cols.map((colCode) => (
<th
key={colCode}
scope="col"
className="px-3 py-2 text-right font-semibold text-forest-ink min-w-[80px]"
>
{colLabel(colCode, tc)}
</th>
))}
{!semMedia && (
<th
scope="col"
className="px-3 py-2 text-right font-semibold text-lichen bg-parchment/20"
>
Média
</th>
)}
</tr>
</thead>
<tbody>
{rows.map((rowCode, ridx) => {
const mean = computeMean(cols, valuesMap, rowCode);
const isLast = ridx === rows.length - 1;
return (
<tr
key={rowCode}
className={clsx(
"border-b hover:bg-parchment/20",
isLast && "border-b-0"
)}
data-testid={`grade-table-replicates-row-${rowCode}`}
>
{/* Leitura label (sticky) */}
<th
scope="row"
className="sticky left-0 z-10 bg-paper px-3 py-1.5 text-left font-medium text-forest-ink border-r border-subtle"
>
{leituraLabel(rowCode, tc)}
</th>
{/* Inputs por CP */}
{cols.map((colCode, cidx) => {
const v = valuesMap[colCode]?.[rowCode] ?? null;
const isHighlighted = highlighted.has(`${colCode}__${rowCode}`);
return (
<td
key={colCode}
className={clsx(
"px-2 py-1 text-right relative",
isHighlighted && "bg-section-overview/30"
)}
data-fill-highlight={isHighlighted ? "true" : undefined}
>
<div className="flex flex-wrap items-center justify-end gap-0.5">
<NumeroInput
disabled={isReadOnly}
limites={limitesDaCelula(campo, colCode, rowCode)}
value={v ?? null}
onValor={(n) => onChange(colCode, rowCode, n)}
data-testid={`grade-table-replicates-input-${colCode}-${rowCode}`}
data-col={colCode}
data-row={rowCode}
className={clsx(
// T-70: min-h-11 (44px) — mesmo alvo de toque da grade principal.
"w-20 min-h-11 px-2 py-1 text-right rounded font-mono text-[13px]",
"border focus:outline-hidden focus:ring-2 focus:ring-accent-500/30",
severidade === "erro"
? "border-status-block-dot/60"
: severidade === "alerta"
? "border-status-warn-dot/60"
: "border-subtle",
isReadOnly
? "bg-parchment/40 text-lichen"
: "bg-paper text-forest-ink"
)}
/>
{!isReadOnly && (
<button
type="button"
aria-label={`Fill handle ${colLabel(colCode, tc)} ${leituraLabel(rowCode, tc)}`}
tabIndex={-1}
{...fh.handleProps(ridx, cidx)}
data-testid={`grade-table-replicates-fill-${colCode}-${rowCode}`}
className={clsx(
"w-2 h-3 rounded-sm cursor-crosshair",
"bg-forest-ink/40 hover:bg-forest-ink/70",
"shrink-0"
)}
/>
)}
</div>
</td>
);
})}
{/* Média (read-only) */}
{!semMedia && (
<td
className="px-3 py-1.5 text-right font-mono text-lichen bg-parchment/10"
data-testid={`grade-table-replicates-media-${rowCode}`}
>
{mean === null ? "—" : mean.toFixed(3)}
</td>
)}
</tr>
);
})}
</tbody>
</table>
</div>
);
}
