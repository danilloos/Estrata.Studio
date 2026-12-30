"use client";

import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { StatusTransicao } from "@/components/ui/StatusTransicao";
import {
ROTULO_DEVOLVER,
ehDevolucao,
FICHA_ACAO_LABEL,
FICHA_PARECERES,
FICHA_PARECER_LABEL,
FICHA_STATUS_LABEL,
FICHA_TRANSICOES,
exigeJustificativaFicha,
exigeValidadorNaTransicao,
isFichaParecer,
fichaToBadgeStatus,
type FichaStatus,
} from "@/lib/ficha/status";
import type { FichaDetalheRow as FichaDetalheData } from "@/lib/ficha/schema";
import { updateFichaStatusAction } from "../actions";

/**
 * FichaStatusActions (T-40.0) — bloco "Status da ficha" no Detalhe.
 *
 * Client Component (precisa de `useTransition` para chamar a Server Action
 * `updateFichaStatusAction(prev, formData)` e surfacer erros inline — mesmo
 * pattern de `LoteStatusActions` T-16.x).
 *
 * Espelha o modelo T-16.x:
 * - Um `<form>` por transição permitida pela state machine
 * (`FICHA_TRANSICOES` em lib/ficha/status.ts).
 * - Quando a transição exige justificativa (descartado/reprovado/repetido),
 * `<textarea>` é renderizado inline (visível sempre).
 * - Quando o destino é validado/reprovado/repetido, `<select>` de parecer
 * técnico (aprovado/reprovado/repetir/em_analise) é exibido.
 *
 * Diferenças vs LoteStatusActions:
 * - Sem "motor" de sugestão (não há regra de tolerância equivalente à
 * `toleranciaTeor` — CEP é futuro T-41).
 * - `descartado` é sink (terminal sem volta) — mensagem informativa.
 *
 * Layout:
 * ┌─ Status da ficha ─────────────────────────────────────┐
 * │ Status atual: [Validado] │
 * │ │
 * │ [Reabrir como rascunho] [Reprovar ficha ▲] │
 * │ ↑ sem justificativa ↑ abre textarea inline │
 * └────────────────────────────────────────────────────────┘
 */
export interface FichaStatusActionsProps {
ficha: FichaDetalheData;
/**
 * T-272 F11 (DECISÃO-116): resultado de `ehValidadorFicha` calculado na página (mesmo gate da grade).
 * Sem ele (operador), validar/reprovar/repetir e qualquer saída de status final ficam ocultos.
 */
podeValidar?: boolean;
/** 0227: o laboratório só descarta o próprio rascunho; sem isso o botão Descartar some. */
podeDescartar?: boolean;
/** 0227: destinos que `podeTransitarFicha` aceita (laboratório), decididos na página. Sem a lista, vale a máquina de estados. */
destinosPermitidos?: readonly string[];
}

export function FichaStatusActions({ ficha, podeValidar = false, podeDescartar = true, destinosPermitidos }: FichaStatusActionsProps) {
const statusAtual: FichaStatus = ficha.status;
const todas = FICHA_TRANSICOES[statusAtual];
// Mesma regra do servidor (`exigeValidadorNaTransicao`): oculta, não desabilita.
const permitted = todas.filter(
  (t) =>
    (podeValidar || !exigeValidadorNaTransicao(statusAtual, t)) &&
    (podeDescartar || t !== "descartado") &&
    (!destinosPermitidos || destinosPermitidos.includes(t)),
);
  const podeEscrever = usePodeEscrever();

return (
<section
className="bg-paper border border-subtle rounded-lg p-5"
data-testid="ficha-detalhe-status-actions"
aria-label="Status da ficha"
>
<h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
Status da ficha
</h2>

{/* Linha 1: status atual */}
<div className="flex items-center gap-2 mb-3">
<span className="text-app-body text-lichen">Status atual:</span>
<StatusBadge status={fichaToBadgeStatus(statusAtual)} />
<span className="text-app-body text-lichen ml-2">
({FICHA_STATUS_LABEL[statusAtual]})
</span>
</div>

{/* Linha 2: transições ou mensagem terminal */}
{!podeEscrever ? null : todas.length === 0 ? (
<div
className="mt-4 py-4 px-4 bg-parchment rounded-lg text-app-body text-lichen"
data-testid="ficha-status-terminal"
>
Ficha descartada — estado terminal sem transições disponíveis.
</div>
) : permitted.length === 0 ? null : (
<div
className="mt-4 flex flex-col gap-3"
data-testid="ficha-status-acoes"
>
{permitted.map((target) => {
const devolve = ehDevolucao(statusAtual, target, podeValidar);
return (
<StatusTransicao
key={target}
target={target}
label={devolve ? ROTULO_DEVOLVER : FICHA_ACAO_LABEL[target]}
testPrefix="ficha-status"
campos={{ fichaId: ficha.id }}
exigeJustificativa={devolve || exigeJustificativaFicha(target)}
descricao={devolve ? "A ficha volta a rascunho para quem preencheu corrigir, com o motivo escrito aqui. Não abre não conformidade." : undefined}
executar={(fd) => updateFichaStatusAction(null, fd)}
classeContainer={clsxForm(target)}
classeBotao={(pending) => clsxButton(target, pending)}
dataAttrs={{
"data-status-atual": statusAtual,
"data-status-destino": target,
}}
justificativaLabel={devolve ? "O que corrigir (mínimo 20 caracteres)" : "Justificativa técnica (mínimo 20 caracteres)"}
campoExtra={
target === "validado" || target === "reprovado" || target === "repetido"
? {
nome: "parecer",
render: (valor, setValor) => (
<label className="block">
<span className="block text-[13px] text-lichen font-semibold mb-1">
Parecer técnico
</span>
<select
value={valor}
onChange={(e) => setValor(e.target.value)}
className={inputCls()}
data-testid={`ficha-status-parecer-${target}`}
>
<option value="">— Sem parecer —</option>
{FICHA_PARECERES.filter(isFichaParecer).map((p) => (
<option key={p} value={p}>
{FICHA_PARECER_LABEL[p]}
</option>
))}
</select>
</label>
),
}
: undefined
}
/>
);
})}
</div>
)}
</section>
);
}

// ----------------------------------------------------------------------------
// clsx helpers
// ----------------------------------------------------------------------------

function clsxForm(target: FichaStatus): string {
const tone =
target === "descartado" || target === "reprovado"
? "border-status-block-dot/40 bg-status-block-bg/10"
: target === "validado"
? "border-status-ok-dot/40 bg-status-ok-bg/10"
: "border-subtle bg-parchment/30";
return ["p-3 rounded-lg border transition-colors", tone].join(" ");
}

function clsxButton(target: FichaStatus, pending: boolean): string {
const tone =
target === "descartado" || target === "reprovado"
? "bg-status-block-dot text-parchment hover:bg-status-block-text"
: target === "validado"
? "bg-status-ok-dot text-parchment hover:bg-status-ok-text"
: target === "repetido"
? "bg-status-warn-dot text-parchment hover:bg-status-warn-text"
: "bg-accent-700 text-paper hover:bg-accent-900";
return [
"w-full sm:w-auto px-4 py-2 rounded font-sans font-semibold text-app-body",
"transition-colors focus:outline-hidden focus:ring-2 focus:ring-offset-1 focus:ring-accent-500",
pending ? "opacity-60 cursor-not-allowed" : "cursor-pointer",
tone,
].join(" ");
}

function inputCls(): string {
return [
"w-full px-3 py-2 border border-subtle rounded",
"text-app-body text-forest-ink resize-y",
"focus:outline-hidden focus:border-accent-500 focus:ring-1 focus:ring-accent-500",
].join(" ");
}
