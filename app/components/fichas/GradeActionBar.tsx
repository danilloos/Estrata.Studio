"use client";

/**
 * GradeActionBar — rodapé da ficha com 7 ações (T-40.B Phase 2c).
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.5
 * (princípio Excel-inspired #10 — action bar inferior).
 *
 * **7 ações:**
 * 1. Salvar rascunho — flush manual do auto-save (debounce bypass).
 * 2. Validar — form `novoStatus=validado` (justificativa ≥20 chars, 2026-08-29).
 * 3. Repetir — form `novoStatus=repetido` (justificativa ≥20 chars).
 * 4. Descartar — form `novoStatus=descartado` (justificativa ≥20 chars).
 * 5. Exportar Excel — `<a>` comum (não `<Link>`: o prefetch executaria a rota) para `/api/fichas/[id]/export?format=xlsx`.
 * 6. Exportar PDF — `<a>` comum para `/api/fichas/[id]/export?format=pdf`.
 * 7. Ver histórico  — toggle `<GradeHistoricoModal>`.
 *
 * **Visibilidade condicional (spec §6.5.5):**
 * - Salvar/Validar/Repetir/Descartar: ocultos quando `isFichaStatusTerminal(status)`
 * (ficha finalizada = somente leitura, sem transições de validação).
 * - Repetir/Descartar/Validar: ocultos quando state machine não permite
 * (`FICHA_TRANSICOES[status]` não inclui o destino).
 * - Validar: oculto quando `podeValidar=false` (role gate server-side).
 * - Exportar Excel/PDF/Ver histórico: sempre visíveis.
 *
 * **State machine:** usa `FICHA_TRANSICOES`, `FICHA_ACAO_LABEL`,
 * `exigeJustificativaFicha` de `lib/ficha/status.ts` (canônico).
 *
 * **Padrão de forms:** um `<form>` por transição com hidden inputs + textarea
 * quando justificativa é exigida. Mesmo padrão de `FichaStatusActions` (T-40.0)
 * e `GradeSidebar` Validar button (T-40.B Phase 2b).
 *
 * **T-40.B Phase 2c (2026-08-05).**
 *
 * **T-70 (2026-08-20):** botões min-h-11 (44px) — são as ações mais
 * consequentes da prancheta (Validar/Repetir/Descartar fecham o registro),
 * não podiam ficar abaixo do alvo de toque mínimo.
 */

import { useCallback, useState, type FormEvent } from "react";
import clsx from "clsx";
import {
ROTULO_DEVOLVER,
ehDevolucao,
FICHA_ACAO_LABEL,
FICHA_TRANSICOES,
exigeJustificativaFicha,
isFichaStatusTerminal,
type FichaStatus,
} from "@/lib/ficha/status";
import {
updateFichaStatusAction,
type UpdateFichaStatusState,
} from "@/app/(operacao)/fichas/actions";
import type { FichaVersaoRow } from "@/lib/ficha/schema";
import { BOTAO_PDF_NAO_VALIDADO, fichaPrecisaDeMarca } from "@/lib/ficha/emissao";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { GradeHistoricoModal } from "./GradeHistoricoModal";
import {
DescartarRascunhoIcon,
ExportarPdfIcon,
ExportarPlanilhaIcon,
ReabrirIcon,
ReprovarIcon,
SalvarIcon,
TentarDeNovoIcon,
ValidarIcon,
} from "@/components/icons/acao";

export interface GradeActionBarProps {
readonly fichaId: string;
readonly status: FichaStatus;
/** Role gate server-side (computado em page.tsx). */
readonly podeValidar: boolean;
/** Versões para o modal histórico. */
readonly versoes: readonly FichaVersaoRow[];
/**
* Flush do auto-save — bypassa debounce e persiste valores frescos.
* Quando undefined, botão "Salvar" é omitido (caller opt-out).
*/
readonly onSaveManual?: () => Promise<boolean> | boolean;
/** Estado do auto-save — desabilita botão Salvar durante saving. */
readonly autoSaveStatus?: "idle" | "saving" | "saved" | "error" | "conflict";
/**
* T-200: a FE tem exportação em Excel? Decidido no servidor
* (`EXPORTERS`) — sem exportador o botão some, em vez de levar a um 501.
*/
readonly excelDisponivel?: boolean;
/**
* 0227: o laboratório descarta só o próprio rascunho (`podeDescartarFicha`, decidido em page.tsx).
* Padrão `true`: quem já escrevia na obra não muda.
*/
readonly podeDescartar?: boolean;
/**
* 0227: destinos que `podeTransitarFicha` aceita para esta ficha, decididos em page.tsx (laboratório). Sem a lista,
* vale a máquina de estados de sempre.
*/
readonly destinosPermitidos?: readonly string[];
/**
 * 0228: baixar a ficha. Decidido em page.tsx por `exportacoesDaFicha` (a mesma função da rota): sem permissão, sem botão.
 * Antes da validação o PDF diz "(não validado)". Padrão `true`.
 */
readonly exportDisponivel?: boolean;
readonly className?: string;
}

export function GradeActionBar({
fichaId,
status,
podeValidar,
versoes,
onSaveManual,
autoSaveStatus,
excelDisponivel = true,
podeDescartar = true,
destinosPermitidos,
exportDisponivel = true,
className,
}: GradeActionBarProps) {
const isTerminal = isFichaStatusTerminal(status);
// P-05: papel de consulta não vê botão de escrita (as células usam o mesmo hook).
const podeEscrever = usePodeEscrever();
const [historicoOpen, setHistoricoOpen] = useState(false);
const [saving, setSaving] = useState(false);

const permitted = FICHA_TRANSICOES[status].filter((d) => !destinosPermitidos || destinosPermitidos.includes(d));

// Validar visível quando: status permite transição para "validado" E
// role gate ok E não terminal.
const podeValidarVisible =
podeEscrever &&
!isTerminal &&
permitted.includes("validado") &&
podeValidar;

// Reprovar visível quando: status permite transição para "reprovado" E
// role gate ok E não terminal (funil Control S3, 2026-08-24 — sem este
// botão, fichas Wave 1 nunca chegavam a 'reprovado' pela UI e a NC
// automática ficava inalcançável pra quase todo o catálogo). Reusa
// `podeValidar` como o mesmo gate de papel do Validar — `exigeValidador`
// exige o mesmo papel (admin/gestor) pros dois destinos.
// P-02: validado/reprovado são "terminais" só para edição; a reabertura
// (validado → reprovado/repetido, reprovado → repetido) vem da máquina de
// estados, então Reprovar/Repetir/Descartar seguem `permitted`, não `isTerminal`.
const podeReprovarVisible =
podeEscrever &&
permitted.includes("reprovado") &&
podeValidar;

// Repetir visível quando: status permite transição para "repetido" E
// role gate ok — `exigeValidador` cobre "repetido" também,
// então sem o gate o operador via o botão e a action recusava.
const podeRepetirVisible =
podeEscrever && permitted.includes("repetido") && podeValidar;

// Devolver para correção (DECISÃO-368): quem valida manda a ficha em ensaio de volta a rascunho, com motivo; não abre NC.
const podeDevolverVisible =
podeEscrever && permitted.includes("rascunho") && ehDevolucao(status, "rascunho", podeValidar);

// Descartar visível quando: status permite transição para "descartado".
const podeDescartarVisible =
podeEscrever && podeDescartar && permitted.includes("descartado");

// Salvar visível quando: onSaveManual fornecido E não terminal E auto-save
// está em estado idle/saved/error (não saving ativo do auto-save; mas
// permitimos override para que user possa forçar flush mesmo com auto-save
// em saving desde que our local saving flag esteja false).
const podeSalvarVisible = podeEscrever && !isTerminal && !!onSaveManual;

// A6: avanço de status (rascunho → coleta/ensaio, coleta/repetido → ensaio).
// Sem justificativa; gate de papel só ao reabrir ficha finalizada
// (`exigeValidadorNaTransicao`). Sem isto a ficha nova ficava presa em
// rascunho, pois Validar só aparece em em_ensaio. Sem filtro de terminal:
// `repetido` é terminal p/ edição mas reabre em em_ensaio; a state machine
// já esconde o botão em validado/reprovado/descartado.
// T-272 F4: a ficha finalizada (`repetido`) só reabre com validador (gestor/admin).
const destinosAvanco = (["em_coleta", "em_ensaio"] as const).filter(
(d) => podeEscrever && permitted.includes(d) && (!isTerminal || podeValidar)
);

const handleSave = useCallback(async () => {
if (!onSaveManual) return;
if (saving) return;
setSaving(true);
try {
await onSaveManual();
} finally {
setSaving(false);
}
}, [onSaveManual, saving]);

const isSalvaDisabled =
saving || autoSaveStatus === "saving";

return (
<footer
className={clsx(
"sticky bottom-0 z-10",
"bg-paper border-t border-parchment",
"px-4 py-3",
"flex flex-wrap items-center gap-2",
className
)}
role="region"
aria-label="Ações da ficha"
data-testid="grade-action-bar"
data-status={status}
data-terminal={isTerminal ? "true" : undefined}
>
{/* Grupo esquerda: Salvar + status actions (Repetir/Descartar/Validar). */}
<div
className="flex flex-wrap items-center gap-2 flex-1 min-w-0"
data-testid="grade-action-bar-status-group"
>
{podeSalvarVisible && (
<button
type="button"
onClick={handleSave}
disabled={isSalvaDisabled}
className={clsx(
"inline-flex items-center gap-2 px-3 py-2.5 min-h-11 rounded-md text-app-body font-semibold",
"bg-parchment text-forest-ink hover:bg-parchment/80",
"disabled:opacity-50 disabled:cursor-not-allowed",
"transition-colors duration-100"
)}
title="Forçar salvamento imediato (ignora debounce de 1500ms)"
data-testid="grade-action-salvar"
data-saving={saving ? "true" : undefined}
>
<SalvarIcon width={20} height={20} />
{saving ? "Salvando…" : "Salvar rascunho"}
</button>
)}

{destinosAvanco.map((destino) => (
<FormTransicaoAcaoRapida
key={destino}
fichaId={fichaId}
target={destino}
tone="neutral"
/>
))}

{podeValidarVisible && (
<FormTransicaoAcaoRapida
fichaId={fichaId}
target="validado"
tone="success"
/>
)}

{podeReprovarVisible && (
<FormTransicaoAcaoRapida
fichaId={fichaId}
target="reprovado"
tone="danger"
/>
)}

{podeDevolverVisible && (
<FormTransicaoAcaoRapida
fichaId={fichaId}
target="rascunho"
tone="attention"
devolucao
/>
)}

{podeRepetirVisible && (
<FormTransicaoAcaoRapida
fichaId={fichaId}
target="repetido"
tone="attention"
/>
)}

{podeDescartarVisible && (
<FormTransicaoAcaoRapida
fichaId={fichaId}
target="descartado"
tone="danger"
/>
)}
</div>

{/* Grupo direita: Exportar + Histórico. */}
<div
className="flex flex-wrap items-center gap-2 max-w-full"
data-testid="grade-action-bar-export-group"
>
{exportDisponivel && excelDisponivel && (
<a
href={`/api/fichas/${fichaId}/export?format=xlsx`}
className={clsx(
"inline-flex items-center gap-2 px-3 py-2.5 min-h-11 rounded-md text-app-body font-semibold",
"border border-parchment text-forest-ink",
"hover:bg-parchment/60 transition-colors duration-100"
)}
data-testid="grade-action-export-xlsx"
download
>
<ExportarPlanilhaIcon width={20} height={20} />
Exportar Excel
</a>
)}
{exportDisponivel && (
<a
href={`/api/fichas/${fichaId}/export?format=pdf`}
className={clsx(
"inline-flex items-center gap-2 px-3 py-2.5 min-h-11 rounded-md text-app-body font-semibold",
"border border-parchment text-forest-ink",
"hover:bg-parchment/60 transition-colors duration-100"
)}
data-testid="grade-action-export-pdf"
download
>
<ExportarPdfIcon width={20} height={20} />
{fichaPrecisaDeMarca(status) ? BOTAO_PDF_NAO_VALIDADO : "Exportar PDF"}
</a>
)}
<button
type="button"
onClick={() => setHistoricoOpen(true)}
className={clsx(
"px-3 py-2.5 min-h-11 rounded-md text-app-body font-semibold",
"bg-accent-700 text-paper hover:bg-accent-900",
"transition-colors duration-100"
)}
data-testid="grade-action-historico"
>
Ver histórico
{versoes.length > 0 && (
<span
className="ml-1.5 px-1.5 py-0.5 rounded bg-paper/20 text-app-label font-mono"
data-testid="grade-action-historico-count"
>
{versoes.length}
</span>
)}
</button>
</div>

{/* Modal histórico — renderizado lazy quando aberto. */}
<GradeHistoricoModal
versoes={versoes}
isOpen={historicoOpen}
onClose={() => setHistoricoOpen(false)}
/>
</footer>
);
}

// ----------------------------------------------------------------------------
// Sub-componente: form por transição (Repetir/Descartar/Validar).
// ----------------------------------------------------------------------------

type Tone = "success" | "attention" | "danger" | "neutral";

interface FormTransicaoAcaoRapidaProps {
fichaId: string;
target: FichaStatus;
tone: Tone;
/** Volta a rascunho pedida por quem valida: outro rótulo e motivo obrigatório. */
devolucao?: boolean;
}

function FormTransicaoAcaoRapida({
fichaId,
target,
tone,
devolucao = false,
}: FormTransicaoAcaoRapidaProps) {
// T-61.2 (padrão NfeFormPanel): pending manual — React 18 não sustenta
// isPending de useTransition através de await.
const [pending, setPending] = useState(false);
const [state, setState] = useState<UpdateFichaStatusState>(null);
const [open, setOpen] = useState(false);
const needsJust = devolucao || exigeJustificativaFicha(target);
const label = devolucao ? ROTULO_DEVOLVER : FICHA_ACAO_LABEL[target];

const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
e.preventDefault();
const formData = new FormData(e.currentTarget);
setPending(true);
void (async () => {
try {

const result = await updateFichaStatusAction(null, formData);
setState(result);
if (result !== null && result.ok) setOpen(false);
} finally {
setPending(false);
}
})();
};

// Quando exige justificativa, renderiza como popover inline (não modal
// para manter o pattern de action bar simples).
if (needsJust && !open) {
return (
<button
type="button"
onClick={() => setOpen(true)}
className={clsxButton(tone, false)}
data-testid={`grade-action-${target}`}
data-target={target}
data-expanded={undefined}
>
<IconeAcaoFicha target={target} />
{label}
</button>
);
}

const hasError = state !== null && !state.ok && !!state.error;

return (
<form
onSubmit={handleSubmit}
className={clsx(
"flex flex-col gap-1.5 p-2 rounded-md border",
tone === "danger"
? "border-status-block-dot/40 bg-status-block-bg/10"
: tone === "attention"
? "border-status-warn-dot/40 bg-status-warn-bg/10"
: tone === "success"
? "border-status-ok-dot/40 bg-status-ok-bg/10"
: "border-parchment bg-parchment/20"
)}
data-testid={`grade-action-form-${target}`}
data-target={target}
data-exige-justificativa={needsJust ? "true" : "false"}
>
<input type="hidden" name="fichaId" value={fichaId} />
<input type="hidden" name="novoStatus" value={target} />
{needsJust && (
<label className="block">
<span className="block text-[13px] text-lichen font-semibold mb-1">
{devolucao ? "O que corrigir" : "Justificativa técnica"} * (mínimo 20 caracteres)
</span>
<textarea
name="justificativa"
required
minLength={20}
maxLength={2000}
rows={2}
placeholder={devolucao ? "Ex.: Conferir a massa do corpo de prova 2 e refazer a leitura." : "Ex.: Resultado fora da faixa de aceitação — reensaio necessário."}
className="w-full px-2 py-1 border border-parchment rounded text-app-body text-forest-ink resize-y focus:outline-hidden  focus:ring-1 "
data-testid={`grade-action-justificativa-${target}`}
/>
</label>
)}
<div className="flex items-center gap-2">
<button
type="submit"
disabled={pending}
className={clsxButton(tone, pending)}
data-testid={`grade-action-submit-${target}`}
>
<IconeAcaoFicha target={target} />
{pending ? "Salvando…" : label}
</button>
{needsJust && (
<button
type="button"
onClick={() => setOpen(false)}
disabled={pending}
className="px-2 py-1 text-app-label text-lichen hover:text-forest-ink disabled:opacity-50"
data-testid={`grade-action-cancel-${target}`}
>
Cancelar
</button>
)}
</div>
{hasError && state !== null && !state.ok && state.error && (
<p
className="text-app-label text-status-block-text"
role="alert"
data-testid={`grade-action-error-${target}`}
>
{state.error}
</p>
)}
</form>
);
}

/** Ícone da transição; destinos sem ícone equivalente na biblioteca ficam só com o texto. */
const ICONE_ACAO_FICHA: Partial<Record<FichaStatus, typeof SalvarIcon>> = {
rascunho: ReabrirIcon,
validado: ValidarIcon,
reprovado: ReprovarIcon,
repetido: TentarDeNovoIcon,
descartado: DescartarRascunhoIcon,
};

function IconeAcaoFicha({ target }: { target: FichaStatus }) {
const Icone = ICONE_ACAO_FICHA[target];
return Icone ? <Icone width={20} height={20} /> : null;
}

function clsxButton(tone: Tone, pending: boolean): string {
const toneCls =
tone === "danger"
? "bg-status-block-dot text-parchment hover:bg-status-block-text"
: tone === "attention"
? "bg-status-warn-dot text-parchment hover:bg-status-warn-text"
: tone === "success"
? "bg-status-ok-dot text-parchment hover:bg-status-ok-text"
: "bg-accent-700 text-paper hover:bg-accent-900";
return [
"inline-flex items-center gap-2 px-3 py-2.5 min-h-11 rounded-md text-app-body font-semibold",
"transition-colors duration-100",
"disabled:opacity-50 disabled:cursor-not-allowed",
pending ? "cursor-not-allowed" : "cursor-pointer",
toneCls,
].join(" ");
}
