"use client";

/**
 * GradeSidebar — painel direito com outputs principais + botão Validar.
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.5.
 *
 * **Layout:**
 * - Heading "Resumo"
 * - Lista de outputs_principais (label + valor + StatusBadge por item)
 * - Fallback: até 5 erros em formula_output não listados em outputs_principais
 * - Rodapé: botão "Validar ficha" — só visível quando status === "em_ensaio"
 * E podeValidar (role gate server-side). Disabled quando há erros bloqueantes.
 *
 * **Renderização condicional:**
 * - Sem `outputs_principais` no spec E sem inconsistências → retorna null (não
 * renderiza nada — caller decide via `shouldShowSidebar` se inclui placeholder)
 * - Botão Validar segue padrão `FichaStatusActions`: `useTransition` + FormData
 * com `fichaId` + `novoStatus: "validado"` → `updateFichaStatusAction`.
 * - Justificativa técnica (≥20 chars) obrigatória desde 2026-08-29 (DS §6.3
 * "validar ficha" é ação irreversível — `exigeJustificativaFicha("validado")`).
 *
 * **T-40.B Phase 2b (2026-08-04).**
 */

import { useState } from "react";
import clsx from "clsx";
import { StatusBadge, type StatusBadgeStatus } from "@/components/ui/StatusBadge";
import type {
FichaSpec,
Inconsistencia,
Severidade,
} from "@/lib/domain/ficha_catalogo/_types";
import { ehStatusBinario, palavraDaSaida, rotuloDaSaida } from "@/lib/domain/ficha_catalogo/_rotulos";
import { formatDecimalAte } from "@/lib/domain/format";
import type { FichaStatus } from "@/lib/ficha/status";
import {
updateFichaStatusAction,
type UpdateFichaStatusState,
} from "@/app/(operacao)/fichas/actions";

export interface GradeSidebarProps {
spec: FichaSpec;
resultadoCalc: Record<string, unknown>;
inconsistencias: Inconsistencia[];
status: FichaStatus;
/** Role gate server-side (resultado de podeTransitarFichaComRole). */
podeValidar: boolean;
fichaId: string;
className?: string;
}

interface OutputItem {
readonly name: string;
readonly label: string;
readonly value: unknown;
readonly badge: StatusBadgeStatus | null;
/** Máximo de casas decimais declarado no catálogo. */
readonly casas?: number;
readonly tooltip?: string;
}

const MAX_FALLBACK_ERROS = 5;

/**
 * Deriva o badge para um output baseado em inconsistencias + presença de valor.
 */
function derivarBadge(
outputName: string,
value: unknown,
inconsistencias: readonly Inconsistencia[]
): StatusBadgeStatus | null {
const matching = inconsistencias.filter((i) => i.campo === outputName);
const erro = matching.find((i) => i.severidade === "erro");
if (erro) return "bloqueado";
const alerta = matching.find((i) => i.severidade === "alerta");
if (alerta) return "atencao";
if (value === null || value === undefined || value === "") return "rascunho";
// Só veredito tem selo de aprovação: 1 aprovado, 0 reprovado. Número comum, contagem, texto e pergunta
// sim/não (que o catálogo não diz se é exigência ou informação) ficam sem selo.
if (outputName === "isc_status_geral") return value === 1 ? "aprovado" : value === 2 ? "atencao" : value === 3 ? "reprovado" : null;
if (ehStatusBinario(outputName)) return value === 1 ? "aprovado" : value === 0 ? "reprovado" : null;
return null;
}

/**
 * Monta o tooltip de proveniência de um output calculado (2026-08-29).
 *
 * O `FichaSpec` já guardava `formula_expr` / `norma` / `nota` por fórmula,
 * mas nada disso chegava à tela: numa conferência de auditoria era preciso
 * abrir o catálogo TS para saber a origem do número. Retorna `undefined`
 * quando não há fórmula (o item é campo de entrada e usa o tooltip do
 * próprio campo).
 */
export function tooltipDaFormula(formula?: {
readonly formula_expr?: string;
readonly norma?: string;
readonly nota?: string;
}): string | undefined {
if (!formula) return undefined;
const partes: string[] = [];
if (formula.formula_expr) partes.push(`= ${formula.formula_expr}`);
if (formula.norma) partes.push(`Fonte: ${formula.norma}`);
if (formula.nota) partes.push(formula.nota);
return partes.length > 0 ? partes.join("\n\n") : undefined;
}

function severidadeToBadge(sev: Severidade): StatusBadgeStatus {
if (sev === "erro") return "bloqueado";
if (sev === "alerta") return "atencao";
return "pendente"; // info
}

/**
 * Filtra inconsistencias que são formula_output (campo começa com formula_ref
 * ou está presente em spec.formulas[].output) E não estão em outputs_principais.
 */
function derivarFallbackErros(
inconsistencias: readonly Inconsistencia[],
spec: FichaSpec,
outputsPrincipais: ReadonlySet<string>
): readonly Inconsistencia[] {
const formulaOutputs = new Set(spec.formulas.map((f) => f.output));
return inconsistencias
.filter((inc) => formulaOutputs.has(inc.campo))
.filter((inc) => !outputsPrincipais.has(inc.campo))
.slice(0, MAX_FALLBACK_ERROS);
}

export function GradeSidebar({
spec,
resultadoCalc,
inconsistencias,
status,
podeValidar,
fichaId,
className,
}: GradeSidebarProps) {
const outputsPrincipais = spec.outputs_principais ?? [];
const outputsPrincipaisSet = new Set(outputsPrincipais);

const items: OutputItem[] = outputsPrincipais.map((name) => {
const campo = spec.resultado_bruto.find((c) => c.name === name);
const formula = spec.formulas.find((f) => f.output === name);
const value = resultadoCalc[name];
return {
name,
label: rotuloDaSaida(spec, name),
value,
badge: derivarBadge(name, value, inconsistencias),
casas: formula?.decimals,
// Proveniência para auditoria (2026-08-29): estes itens são os valores
// CALCULADOS da ficha — o auditor via o número mas não de onde vinha.
// Para campos de entrada segue valendo o tooltip do catálogo; para
// saídas de fórmula, monta-se fórmula + norma-fonte + nota.
tooltip: campo?.tooltip ?? tooltipDaFormula(formula),
};
});

const fallbackErros = derivarFallbackErros(
inconsistencias,
spec,
outputsPrincipaisSet
);

// Sem outputs principais E sem fallback erros → não renderiza nada.
if (items.length === 0 && fallbackErros.length === 0) {
return null;
}

// Botão Validar: visível apenas quando status === "em_ensaio" E podeValidar.
const podeRenderizarBotao = status === "em_ensaio" && podeValidar;
const errosBloqueantes = inconsistencias.filter(
(i) => i.severidade === "erro"
).length;
const podeSubmeter = errosBloqueantes === 0;

return (
<SidebarBody
items={items}
fallbackErros={fallbackErros}
podeRenderizarBotao={podeRenderizarBotao}
podeSubmeter={podeSubmeter}
errosBloqueantes={errosBloqueantes}
fichaId={fichaId}
className={className}
/>
);
}

// ----------------------------------------------------------------------------
// Sub-componente que usa useFormState (deve estar dentro de <form> action=...)
// Separado para que o hook useFormState só rode quando há botão Validar.
// ----------------------------------------------------------------------------

interface SidebarBodyProps {
items: readonly OutputItem[];
fallbackErros: readonly Inconsistencia[];
podeRenderizarBotao: boolean;
podeSubmeter: boolean;
errosBloqueantes: number;
fichaId: string;
className?: string;
}

function SidebarBody({
items,
fallbackErros,
podeRenderizarBotao,
podeSubmeter,
errosBloqueantes,
fichaId,
className,
}: SidebarBodyProps) {
const [state, setState] = useState<UpdateFichaStatusState>(null);
// T-61.2 (padrão NfeFormPanel): pending manual — React 18 não sustenta
// isPending de useTransition através de await.
const [pending, setPending] = useState(false);

const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
e.preventDefault();
const formData = new FormData(e.currentTarget);
setPending(true);
void (async () => {
try {

const result = await updateFichaStatusAction(null, formData);
setState(result);
} finally {
setPending(false);
}
})();
};

const hasError = state !== null && !state.ok && !!state.error;

return (
<aside
className={clsx(
"flex flex-col gap-3",
"lg:sticky lg:top-4 lg:self-start",
"p-4 rounded-md border border-parchment",
"bg-paper",
className
)}
aria-label="Resumo da ficha"
data-grade-sidebar
>
<header className="flex items-center justify-between">
<h2 className="text-app-body font-semibold text-forest-ink">Resumo</h2>
</header>

{items.length > 0 && (
<ul className="flex flex-col gap-2" data-sidebar-outputs>
{items.map((item) => (
<li
key={item.name}
className={clsx(
"flex items-center justify-between gap-2 py-1.5 border-b border-parchment/60 last:border-b-0",
item.tooltip && "cursor-help"
)}
data-output-name={item.name}
title={item.tooltip}
>
<span className="text-app-label text-forest-ink/80 truncate">
{item.label}
</span>
<div className="flex items-center gap-2 shrink-0">
{/* O selo já diz Aprovado ou Reprovado: a palavra não se repete ao lado. */}
{item.badge !== "aprovado" && item.badge !== "reprovado" && (
  <span
  className="text-app-label font-mono text-forest-ink"
  data-output-value
  >
  {palavraDaSaida(item.name, item.value) ?? formatValue(item.value, item.casas)}
  </span>
)}
{item.badge && <StatusBadge status={item.badge} />}
</div>
</li>
))}
</ul>
)}

{fallbackErros.length > 0 && (
<section
className="mt-2 p-2 rounded-md bg-status-block-bg/40"
data-sidebar-fallback-erros
>
<p className="text-app-label font-semibold text-status-block-text mb-1">
Outros erros ({fallbackErros.length}
{fallbackErros.length === MAX_FALLBACK_ERROS ? "+" : ""})
</p>
<ul className="flex flex-col gap-1">
{fallbackErros.map((inc, idx) => (
<li
key={`${inc.campo}-${idx}`}
className="text-app-label text-status-block-text/90"
>
<code className="font-mono">{inc.campo}</code>: {inc.mensagem}
</li>
))}
</ul>
</section>
)}

{podeRenderizarBotao && (
<form onSubmit={handleSubmit} className="mt-2" data-validar-form>
<input type="hidden" name="fichaId" value={fichaId} />
<input type="hidden" name="novoStatus" value="validado" />
<label className="block mb-2">
<span className="block text-[13px] text-lichen font-semibold mb-1">
Justificativa técnica * (mínimo 20 caracteres)
</span>
<textarea
name="justificativa"
required
minLength={20}
maxLength={2000}
rows={2}
placeholder="Ex.: Todos os parâmetros dentro da faixa de aceitação."
className="w-full px-2 py-1 border border-parchment rounded text-app-body text-forest-ink resize-y focus:outline-hidden focus:ring-1"
data-validar-justificativa
/>
</label>
<button
type="submit"
disabled={!podeSubmeter || pending}
className={clsx(
// T-70: min-h-11 (44px) — botão de fechamento do registro na prancheta.
"w-full min-h-11 px-4 py-2 rounded-md",
"bg-accent-700 text-paper font-bold text-app-body",
"transition-colors duration-100",
"hover:bg-accent-900",
"disabled:opacity-50 disabled:cursor-not-allowed"
)}
title={
podeSubmeter
? "Validar ficha"
: `Há ${errosBloqueantes} erro(s) bloqueante(s)`
}
data-validar-button
>
{pending ? "Validando…" : "Validar ficha"}
</button>
{hasError && state !== null && !state.ok && state.error && (
<p
className="mt-2 text-app-label text-status-block-text"
role="alert"
data-validar-error
>
{state.error}
</p>
)}
</form>
)}
</aside>
);
}

/**
 * Formata valor para exibição compacta no sidebar.
 * Números com até 4 casas; null/undefined → "—".
 */
function formatValue(value: unknown, casas?: number): string {
if (value === null || value === undefined || value === "") return "—";
if (typeof value === "number") {
if (!Number.isFinite(value)) return "—";
// Até 4 casas (ou as do catálogo), sem zeros à direita, em pt-BR (vírgula).
return formatDecimalAte(value, casas);
}
if (typeof value === "string") return value;
if (typeof value === "boolean") return value ? "Sim" : "Não";
// Objetos/arrays → JSON compacto (raro para outputs).
try {
return JSON.stringify(value);
} catch {
return String(value);
}
}
