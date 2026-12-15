"use client";

/**
 * GradeTable9Peneiras — renderiza tabela 9 peneiras para granulometria CBUQ.
 *
 * Sub-componente de GradeFicha (T-40.B Phase 2a) que substitui o placeholder
 * "Tipo complexo" para campos `tipo === "table_9peneiras"`.
 *
 * **Layout:**
 * - 1ª coluna (sticky): rótulo da peneira ("5/8\"", "#4", "#200", etc.)
 * - 2ª coluna: input % retida acumulada (editável) + fill handle (canto)
 * - 3ª coluna: % passante = 100 - retida (computado, read-only)
 * - Opcional: 4ª/5ª colunas LSE/LIE quando `tableConfig.faixaLimits` definido
 *
 * **Integração:**
 * - Recebe `campo.tableConfig.rows` como lista de peneiras.
 * - Estado: objeto `{ retida_acumulada: { "5_8": 12.3, ... } }`.
 * - Atualiza via `onChange(name, newValue)` para o parent GradeFicha.
 *
 * **Princípios spec §6.5:**
 * - Princípio 1 (banda): implícito (cada tabela é uma banda)
 * - Princípio 7 (sticky): primeira coluna sticky horizontal
 * - Princípio 8 (headers): header sticky + primeira coluna sticky
 * - Princípio 9 (fill handle): via useFillHandle (vertical drag copia valores)
 *
 * **Fill handle UX:**
 * - Pequeno quadrado no canto inferior-direito de cada input (%retida)
 * - Vertical drag copia o valor da célula origem para as células destino
 * - Overlay destaca as células que serão preenchidas
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.3.
 */

import { clsx } from "clsx";
import { useCallback } from "react";
import type { Campo, TableConfig } from "@/lib/domain/ficha_catalogo/_types";
import { NumeroInput } from "./NumeroInput";
import { limitesDaCelula } from "@/lib/domain/ficha_catalogo/_faixas";
import {
useFillHandle,
cellsInRange,
type CellPos,
type FillPattern,
} from "@/lib/hooks/useFillHandle";

// ----------------------------------------------------------------------------
// Labels humanas para códigos de peneira (tableConfig.rows usa formato normalizado)
// ----------------------------------------------------------------------------

// T-187: + série da DNIT 031/2024-ES Tab. 1 (1", 3/4", 1/4", #8, #16, #30, #50) —
// SPECS §Qualidade-Formulas-R3 §6. Os rótulos antigos ficam para outras tabelas.
const PENEIRA_LABELS: Readonly<Record<string, string>> = {
"1": '1"',
"3_4": '3/4"',
"5_8": '5/8"',
"1_2": '1/2"',
"3_8": '3/8"',
"1_4": '1/4"',
"4": "#4",
"8": "#8",
"10": "#10",
"16": "#16",
"30": "#30",
"40": "#40",
"50": "#50",
"80": "#80",
"100": "#100",
"200": "#200",
};

function peneiraLabel(rowCode: string): string {
return PENEIRA_LABELS[rowCode] ?? rowCode;
}

// ----------------------------------------------------------------------------
// Props
// ----------------------------------------------------------------------------

export interface GradeTable9PeneirasProps {
/** Campo spec com tipo `table_9peneiras` + tableConfig definido. */
readonly campo: Campo;
/** Valor atual do campo (nested shape). Pode ser `null`/undefined se vazio. */
readonly value: unknown;
/** Severidade pior da validação (erro/alerta/info/null). */
readonly severidade: "erro" | "alerta" | "info" | null;
/** True quando a ficha está em modo somente-leitura (aprovada/etc). */
readonly isReadOnly: boolean;
/** Callback quando um valor de peneira muda. */
readonly onChange: (row: string, newValue: number | null) => void;
/** Callback quando fill handle aplica valores a múltiplas células. */
readonly onFillApply?: (
updates: ReadonlyArray<readonly [string, number | null]>
) => void;
/**
* Padrão do fill handle (copy/series). Default `"copy"`.
*
* Repassado para `useFillHandle.defaultPattern`. Quando o caller (GradeFicha)
* passa FillModeSelector, este prop é atualizado em tempo real pelo state
* lifted no parent.
*
* **T-40.B Phase 2b (2026-08-04).**
*/
readonly defaultPattern?: FillPattern;
}

// ----------------------------------------------------------------------------
// Helpers internos
// ----------------------------------------------------------------------------

function readRetidaMap(
value: unknown
): Record<string, number | null> {
if (typeof value !== "object" || value === null) return {};
const outer = value as { retida_acumulada?: unknown };
const inner = outer.retida_acumulada;
if (typeof inner !== "object" || inner === null) return {};
return inner as Record<string, number | null>;
}


// ----------------------------------------------------------------------------
// Componente
// ----------------------------------------------------------------------------

export function GradeTable9Peneiras({
campo,
value,
severidade,
isReadOnly,
onChange,
onFillApply,
defaultPattern = "copy",
}: GradeTable9PeneirasProps) {
const tc = campo.tableConfig as TableConfig | undefined;
const rows = tc?.rows ?? [];
const retidaMap = readRetidaMap(value);

// Fill handle: grid unidimensional (rows × 1 col). Vertical copy entre peneiras.
const handleFill = useCallback(
(from: CellPos, to: CellPos, pattern: FillPattern) => {
if (!onFillApply) return;
const sourceRow = rows[from.row];
if (!sourceRow) return;
const sourceVal = retidaMap[sourceRow] ?? null;
// Vertical: copia para todas as peneiras no range [from.row..to.row]
const updates: Array<[string, number | null]> = [];
const minR = Math.min(from.row, to.row);
const maxR = Math.max(from.row, to.row);
for (let r = minR; r <= maxR; r++) {
if (r === from.row) continue; // origem não muda
const targetRow = rows[r];
if (!targetRow) continue;
// Padrão copy: repete valor origem. Series: incrementa por (r - from.row).
let v: number | null = sourceVal;
if (pattern === "series" && typeof sourceVal === "number") {
v = sourceVal + (r - from.row);
}
updates.push([targetRow, v]);
}
if (updates.length > 0) onFillApply(updates);
},
[rows, retidaMap, onFillApply]
);

const fh = useFillHandle({
gridRows: rows.length,
gridCols: 1, // apenas coluna de input tem fill handle
onFill: handleFill,
defaultPattern,
});

// Células destacadas (overlay) — convertidas para códigos de peneira
const highlightedRows = new Set<string>();
if (fh.previewRange) {
for (const cell of cellsInRange(fh.previewRange)) {
const code = rows[cell.row];
if (code && cell.row !== fh.previewRange.from.row) {
highlightedRows.add(code);
}
}
}

return (
<div
className="my-2 rounded border border-subtle bg-paper overflow-hidden"
data-testid={`grade-table-9peneiras-${campo.name}`}
data-tipo="table_9peneiras"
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
Peneira
</th>
<th scope="col" className="px-3 py-2 text-right font-semibold text-forest-ink">
% Retida acum.
</th>
<th scope="col" className="px-3 py-2 text-right font-semibold text-lichen">
% Passante
</th>
</tr>
</thead>
<tbody>
{rows.map((rowCode, idx) => {
const retida = retidaMap[rowCode] ?? null;
const passante =
typeof retida === "number" ? 100 - retida : null;
const isLast = idx === rows.length - 1;
const isHighlighted = highlightedRows.has(rowCode);
return (
<tr
key={rowCode}
className={clsx(
"border-b hover:bg-parchment/20",
isLast && "border-b-0",
isHighlighted && "bg-section-overview/30"
)}
data-testid={`grade-table-9peneiras-row-${rowCode}`}
data-fill-highlight={isHighlighted ? "true" : undefined}
>
{/* Peneira label (sticky) */}
<th
scope="row"
className="sticky left-0 z-10 bg-paper px-3 py-1.5 text-left font-medium text-forest-ink border-r border-subtle"
>
{peneiraLabel(rowCode)}
</th>
{/* % Retida input + fill handle */}
<td className="px-2 py-1 text-right relative">
<div className="flex flex-wrap items-center justify-end gap-0.5">
<NumeroInput
disabled={isReadOnly}
limites={limitesDaCelula(campo, null, rowCode)}
value={retida ?? null}
onValor={(n) => onChange(rowCode, n)}
data-testid={`grade-table-9peneiras-input-${rowCode}`}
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
aria-label={`Fill handle ${peneiraLabel(rowCode)}`}
tabIndex={-1}
{...fh.handleProps(idx, 0)}
data-testid={`grade-table-9peneiras-fill-${rowCode}`}
className={clsx(
"w-2 h-3 rounded-sm cursor-crosshair",
"bg-forest-ink/40 hover:bg-forest-ink/70",
"shrink-0"
)}
>
{/* sem conteúdo — visual é o quadrado colorido */}
</button>
)}
</div>
</td>
{/* % Passante (computed, read-only) */}
<td
className="px-3 py-1.5 text-right font-mono text-lichen"
data-testid={`grade-table-9peneiras-passante-${rowCode}`}
>
{passante === null ? "—" : passante.toFixed(1)}
</td>
</tr>
);
})}
</tbody>
</table>
</div>
);
}
