"use client";

/**
 * GradeTableLogRows (T-40.NN.6) — renderiza tabela de log repetitivo
 * (N linhas dinâmicas, add/remove) para fichas `tipo === "table_log_rows"`
 * (FE18 temperatura usina, FE21 execução pista, FE24 Merlin IRI/QI).
 *
 * Sub-componente de GradeFicha, mesmo slot dos outros tipos complexos
 * (`table_9peneiras`, `table_replicates`, `polynomial_lookup`).
 *
 * **Diferença estrutural dos outros tipos complexos:** o shape (linhas ×
 * colunas) é FIXO na spec para eles — aqui o número de LINHAS é dinâmico,
 * controlado pelo usuário via botões "+ linha" / "remover linha". Colunas
 * são fixas (`logRowsConfig.colunas`).
 *
 * **Persistência:** só os valores de INPUT (colunas sem `formula_expr`) são
 * armazenados no array de linhas via `onChange`. Colunas calculadas são
 * recomputadas a cada render via `calcularLinhasLog()` — mesmo padrão de
 * "média ao vivo" do `GradeTableReplicates` (não persiste o derivado,
 * recalcula sempre a partir do bruto).
 *
 * **Contexto por linha:** `calcularLinhasLog` mistura `atributosContext`
 * (valores de `spec.atributos` — ex.: `fator_correcao` do FE24) com os
 * campos da própria linha. `atributosContext` aqui é o `values` mesclado
 * inteiro do `GradeFicha` — chaves extras são ignoradas pelo `_safe_eval`.
 *
 * **Sem fill handle nesta versão** — linhas são independentes por natureza
 * (1 leitura/caminhão distinto cada), diferente das colunas de CP em
 * `table_replicates`. Deferido caso apareça demanda real.
 */

import { clsx } from "clsx";
import { useMemo } from "react";
import type { Campo, LogRowColuna } from "@/lib/domain/ficha_catalogo/_types";
import { calcularLinhasLog } from "@/lib/domain/ficha_catalogo/_helpers";
import { avaliarNumero, limitesDaColuna } from "@/lib/domain/ficha_catalogo/_faixas";
import { LIMITE_NAO_CONFIGURADO_ROTULO } from "@/lib/domain/limite_status";
import { ExcluirIcon } from "@/components/icons/acao";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { MensagemFaixa } from "./NumeroInput";

// ----------------------------------------------------------------------------
// Props
// ----------------------------------------------------------------------------

export interface GradeTableLogRowsProps {
/** Campo spec com tipo `table_log_rows` + `logRowsConfig` definido. */
readonly campo: Campo;
/** Valor atual — array de linhas (Record por linha) ou undefined. */
readonly value: unknown;
/** Severidade pior de validação (bordas). */
readonly severidade: "erro" | "alerta" | "info" | null;
/** True quando ficha está somente-leitura. */
readonly isReadOnly: boolean;
/**
* Valores mesclados da ficha (atributos + resultado_bruto + resultado_calc)
* — usado como contexto de fórmulas por linha que referenciam constantes
* da ficha (ex.: FE24 `fator_correcao`).
*/
readonly atributosContext: Readonly<Record<string, unknown>>;
/** Callback quando o array de linhas muda (add/remove/edit). */
readonly onChange: (linhas: readonly Record<string, unknown>[]) => void;
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function readRows(value: unknown): Record<string, unknown>[] {
if (!Array.isArray(value)) return [];
return value as Record<string, unknown>[];
}

function parseCellInput(raw: string, tipo: LogRowColuna["tipo"]): unknown {
if (raw === "") return undefined;
if (tipo === "number") {
const num = Number(raw.replace(",", "."));
return Number.isFinite(num) ? num : undefined;
}
return raw;
}

function formatCellValue(value: unknown, tipo: LogRowColuna["tipo"], paraInput = false): string {
if (value === null || value === undefined) return "";
if (tipo === "number" && typeof value === "number") {
// Campo `type="number"`: o navegador só mostra "63.5" ou "1e+23". O formato pt-BR ("63,5",
// "100.000...") é invalidado pelo navegador e o campo ficava vazio. Célula calculada (texto) segue pt-BR.
if (paraInput) return String(value);
return value.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
}
return String(value);
}

function inputTypeFor(tipo: LogRowColuna["tipo"]): string {
switch (tipo) {
case "number":
return "number";
case "date":
return "date";
case "time":
return "time";
default:
return "text";
}
}

// ----------------------------------------------------------------------------
// Componente
// ----------------------------------------------------------------------------

export function GradeTableLogRows({
campo,
value,
severidade,
isReadOnly,
atributosContext,
onChange,
}: GradeTableLogRowsProps) {
const config = campo.logRowsConfig;
const colunas = config?.colunas ?? [];
const maxLinhas = config?.maxLinhas;

const rawRows = readRows(value);

// Linhas com colunas calculadas resolvidas (display only — não persiste
// o derivado, mesmo padrão de "Média" do GradeTableReplicates).
// T-227 S3a: os lim_* configurados (vindos do contexto da grade) entram por
// último, para um campo de linha com o mesmo nome não sobrescrever o limite.
const limites = useMemo(
() =>
Object.fromEntries(
Object.entries(atributosContext).filter(
([k, v]) => k.startsWith("lim_") && typeof v === "number"
)
) as Record<string, number>,
[atributosContext]
);
const displayRows = useMemo(
() => calcularLinhasLog(colunas, atributosContext, rawRows, limites),
[colunas, atributosContext, rawRows, limites]
);

const atMaxLinhas =
maxLinhas !== undefined && rawRows.length >= maxLinhas;

const handleCellChange = (rowIdx: number, colName: string, newValue: unknown) => {
const next = rawRows.map((row, i) =>
i === rowIdx ? { ...row, [colName]: newValue } : row
);
onChange(next);
};

const handleAddRow = () => {
if (atMaxLinhas) return;
onChange([...rawRows, {}]);
};

const handleRemoveRow = (rowIdx: number) => {
onChange(rawRows.filter((_, i) => i !== rowIdx));
};

return (
// `contain-inline-size`: sem ele, a soma das colunas alarga a grade de fora e o cabeçalho da ficha sai da tela.
<div
className="my-2 rounded border border-subtle bg-paper overflow-hidden contain-inline-size"
data-testid={`grade-table-log-rows-${campo.name}`}
data-tipo="table_log_rows"
>
<div className="flex items-center justify-between px-3 py-2 bg-parchment/30 border-b border-subtle">
<span
className="text-[13px] font-semibold text-forest-ink"
data-testid={`grade-table-log-rows-titulo-${campo.name}`}
>
{campo.label}
{campo.required !== false && (
<>
{" "}
<span className="text-status-block-dot">*</span>{" "}
<span className="text-app-label font-normal text-lichen">obrigatória para validar</span>
</>
)}
</span>
<span
className="text-app-label text-lichen font-mono"
data-testid={`grade-table-log-rows-count-${campo.name}`}
>
{rawRows.length}
{maxLinhas !== undefined ? ` / ${maxLinhas}` : ""}{" "}
{maxLinhas === undefined && rawRows.length === 1 ? "linha" : "linhas"}
</span>
</div>

<div className="overflow-x-auto">
<table className="w-full border-collapse text-[13px]">
<thead className="sticky top-0 z-10 bg-paper">
<tr className="border-b border-subtle">
{colunas.map((coluna) => (
<th
key={coluna.name}
scope="col"
title={coluna.tooltip}
className={clsx(
"px-2 py-2 text-left font-semibold text-forest-ink whitespace-nowrap",
coluna.formula_expr && "text-lichen bg-parchment/20"
)}
>
{coluna.label}
{coluna.formula_expr && (
<span
aria-hidden="true"
className="ml-1 text-accent-500 text-[12px]"
title="Calculado por fórmula"
>
ƒ
</span>
)}
</th>
))}
{!isReadOnly && (
<th scope="col" className="px-2 py-2 w-10">
<span className="sr-only">Remover linha</span>
</th>
)}
</tr>
</thead>
<tbody>
{displayRows.length === 0 && (
<tr>
<td
colSpan={colunas.length + (isReadOnly ? 0 : 1)}
className="px-3 py-4 text-center text-app-label text-lichen italic"
data-testid={`grade-table-log-rows-empty-${campo.name}`}
>
Nenhum registro ainda.
</td>
</tr>
)}
{displayRows.map((row, rowIdx) => (
<tr
key={rowIdx}
className="border-b hover:bg-parchment/20"
data-testid={`grade-table-log-rows-row-${campo.name}-${rowIdx}`}
>
{colunas.map((coluna) => {
const isComputed = Boolean(coluna.formula_expr);
const rawValue = row[coluna.name];
if (isComputed) {
return (
<td
key={coluna.name}
className="px-2 py-1 font-mono text-lichen bg-parchment/10 whitespace-nowrap"
data-testid={`grade-table-log-rows-cell-${campo.name}-${rowIdx}-${coluna.name}`}
>
{row[`${coluna.name}__sem_limite`] === true ? (
<StatusBadge status="nao_iniciada" label={LIMITE_NAO_CONFIGURADO_ROTULO} />
) : rawValue === null || rawValue === undefined ? (
"—"
) : (
formatCellValue(rawValue, coluna.tipo)
)}
</td>
);
}
const faixa =
coluna.tipo === "number"
? avaliarNumero(rawRows[rowIdx]?.[coluna.name], limitesDaColuna(coluna))
: ({ estado: "ok" } as const);
const faixaId = `faixa-${campo.name}-${rowIdx}-${coluna.name}`;
return (
<td key={coluna.name} className="px-1 py-1">
<input
type={inputTypeFor(coluna.tipo)}
aria-invalid={faixa.estado === "bloqueio" || undefined}
aria-describedby={faixa.estado === "ok" ? undefined : faixaId}
disabled={isReadOnly}
value={formatCellValue(rawRows[rowIdx]?.[coluna.name], coluna.tipo, true)}
onChange={(e) =>
handleCellChange(
rowIdx,
coluna.name,
parseCellInput(e.target.value, coluna.tipo)
)
}
data-testid={`grade-table-log-rows-input-${campo.name}-${rowIdx}-${coluna.name}`}
className={clsx(
"w-full min-w-[90px] px-2 py-1 rounded font-sans text-[13px] text-forest-ink",
"border bg-paper focus:outline-hidden focus:ring-2 focus:ring-accent-500/30",
severidade === "erro"
? "border-status-block-dot/60"
: severidade === "alerta"
? "border-status-warn-dot/60"
: "border-subtle",
isReadOnly && "bg-parchment/40 text-lichen cursor-not-allowed"
)}
/>
{faixa.estado !== "ok" && <MensagemFaixa id={faixaId} avaliacao={faixa} />}
</td>
);
})}
{!isReadOnly && (
<td className="px-2 py-1 text-center">
<button
type="button"
onClick={() => handleRemoveRow(rowIdx)}
aria-label={`Remover linha ${rowIdx + 1}`}
data-testid={`grade-table-log-rows-remove-${campo.name}-${rowIdx}`}
className="inline-flex items-center justify-center w-6 h-6 rounded text-status-block-dot hover:bg-status-block-bg font-bold leading-none"
>
<ExcluirIcon width={16} height={16} />
</button>
</td>
)}
</tr>
))}
</tbody>
</table>
</div>

{!isReadOnly && (
<div className="px-3 py-2 border-t border-subtle bg-parchment/10">
<button
type="button"
onClick={handleAddRow}
disabled={atMaxLinhas}
data-testid={`grade-table-log-rows-add-${campo.name}`}
className={clsx(
"px-3 py-1.5 rounded text-app-label font-semibold",
atMaxLinhas
? "bg-parchment text-lichen cursor-not-allowed"
: "bg-section-overview text-forest-ink hover:bg-section-overview/70"
)}
>
+ Adicionar linha
</button>
{atMaxLinhas && (
<span className="ml-2 text-app-label text-lichen">
Limite de {maxLinhas} linhas atingido.
</span>
)}
</div>
)}
</div>
);
}
