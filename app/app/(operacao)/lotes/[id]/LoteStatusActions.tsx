"use client";

import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CalcPopover } from "@/components/ui/CalcPopover";
import { StatusTransicao } from "@/components/ui/StatusTransicao";
import {
  LOTE_TRANSICOES,
  ACAO_LABEL,
  exigeJustificativa,
  type LoteStatus,
} from "@/lib/lote/status";
import type { DecisaoRegra } from "@/lib/domain/types";
import { buildLoteStatusOp } from "@/lib/offline/queue";
import { updateLoteStatusAction } from "./actions";
import type { LoteDetalhe as LoteDetalheData } from "@/lib/lote/schema";

/**
 * LoteStatusActions (T-16.x) — bloco "Status do lote" no Detalhe.
 *
 * Client Component (precisa de `useTransition` para chamar a Server Action
 * `updateLoteStatusAction(prev, formData)` e surfacer erros inline — mesmo
 * pattern de `NfeFormPanel`). Um `<form>` por transição permitida pela
 * máquina de estados (`LOTE_TRANSICOES`).
 *
 * Sugestão do motor T-14 (`toleranciaTeor`) é computada no `page.tsx`
 * (server-side, função pura) e recebida como prop `sugestaoMotor`. Quando
 * presente, destaca qual botão corresponde à decisão do motor (anel
 * `ring-attention`) + mostra `<CalcPopover>` com a memória de cálculo.
 *
 * `atencao` (motor) → persistido como `valido` (dentro da tolerância).
 * A UI mostra badge "Atenção" complementar à persistida.
 *
 * T-105: `sugestaoTemperatura` é uma SEGUNDA decisão independente (faixa de
 * temperatura de usinagem, `toleranciaTemperatura`) — renderizada como seu
 * próprio bloco. O destaque do botão combina as duas: pega a
 * mais severa (bloqueado > atencao > valido) entre as decisões presentes —
 * se qualquer uma pedir bloqueio, o botão "Bloquear lote" é destacado.
 *
 * Layout:
 *   ┌─ Status do lote ──────────────────────────────────────┐
 *   │ Status atual: [Valido]                                │
 *   │ Sugestão pelo teor de ligante: [Bloquear] Δ=0,42 p.p. > 0,3 p.p.  ƒ      │
 *   │ (quando motor sugere diferente do atual)              │
 *   │                                                       │
 *   │ [Marcar como válido]   [Bloquear lote ▲]              │
 *   │ ↑ sem justificativa     ↑ abre textarea inline        │
 *   └───────────────────────────────────────────────────────┘
 *
 * Quando o status atual é terminal (`liberado`), `LOTE_TRANSICOES[liberado]`
 * é `[]` — renderizamos mensagem informativa em vez de botões.
 */
export interface LoteStatusActionsProps {
  lote: LoteDetalheData;
  sugestaoMotor: DecisaoRegra | null;
  /** T-105: segunda sugestão independente (faixa de temperatura de usinagem). */
  sugestaoTemperatura?: DecisaoRegra | null;
}

/** Severidade pra escolher a decisão mais restritiva entre as sugestões
 *  presentes: bloqueado > atencao > valido. */
const SEVERIDADE: Record<DecisaoRegra["status"], number> = {
  valido: 0,
  atencao: 1,
  bloqueado: 2,
};

function decisaoMaisSevera(decisoes: (DecisaoRegra | null)[]): DecisaoRegra | null {
  let pior: DecisaoRegra | null = null;
  for (const d of decisoes) {
    if (d === null) continue;
    if (pior === null || SEVERIDADE[d.status] > SEVERIDADE[pior.status]) pior = d;
  }
  return pior;
}

export function LoteStatusActions({
  lote,
  sugestaoMotor,
  sugestaoTemperatura = null,
}: LoteStatusActionsProps) {
  const statusAtual: LoteStatus = lote.status;
  const permitted = LOTE_TRANSICOES[statusAtual];
  const podeEscrever = usePodeEscrever();

  // Mapa visual: destaque para o botão que corresponde à decisão MAIS
  // SEVERA entre as sugestões presentes (teor + temperatura). `atencao`
  // (motor) → DB `valido` (dentro da tolerância). Destacamos só quando o
  // motor diz algo diferente do status atual (evita destaque redundante em
  // lote já alinhado com o motor).
  const piorDecisao = decisaoMaisSevera([sugestaoMotor, sugestaoTemperatura]);
  const statusPersistidoAlvo: LoteStatus | null =
    piorDecisao === null
      ? null
      : piorDecisao.status === "bloqueado"
      ? "bloqueado"
      : "valido";

  const destaqueMotor =
    statusPersistidoAlvo !== null && statusPersistidoAlvo !== statusAtual
      ? statusPersistidoAlvo
      : null;

  // Destaque de CADA seção é individual (diverge do status atual sozinha),
  // não o combinado — senão uma sugestão "valido" apareceria destacada só
  // porque a OUTRA sugestão bloqueou (confuso: pareceria que o teor também
  // está fora, quando só a temperatura está).
  const destacaSecao = (decisao: DecisaoRegra | null): boolean => {
    if (decisao === null) return false;
    const alvo: LoteStatus = decisao.status === "bloqueado" ? "bloqueado" : "valido";
    return alvo !== statusAtual;
  };

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="lote-detalhe-status-actions"
      aria-label="Status do lote"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
        Status do lote
      </h2>

      {/* Linha 1: status atual */}
      <div className="flex items-center gap-2 mb-3">
        <span className="text-app-body text-lichen">Status atual:</span>
        <StatusBadge status={statusAtual} />
      </div>

      {/* Linha 2: sugestões do motor (teor + temperatura, quando disponíveis) */}
      {sugestaoMotor && (
        <SugestaoMotor
          decisao={sugestaoMotor}
          destaque={destacaSecao(sugestaoMotor)}
        />
      )}
      {sugestaoTemperatura && (
        <SugestaoMotor
          titulo="Sugestão pela temperatura:"
          testIdSuffix="-temperatura"
          decisao={sugestaoTemperatura}
          destaque={destacaSecao(sugestaoTemperatura)}
        />
      )}

      {/* Linha 3: formas de transição (ou mensagem de estado terminal) */}
      {!podeEscrever ? null : permitted.length === 0 ? (
        <div
          className="mt-4 py-4 px-4 bg-status-ok-bg rounded-lg text-app-body text-status-ok-text"
          data-testid="lote-status-terminal"
        >
          Lote liberado para aplicação — fluxo de qualidade concluído.
        </div>
      ) : (
        <div
          className="mt-4 flex flex-col gap-3"
          data-testid="lote-status-acoes"
        >
          {permitted.map((target) => (
            <StatusTransicao
              key={target}
              target={target}
              label={ACAO_LABEL[target]}
              testPrefix="lote-status"
              campos={{ loteId: lote.id }}
              exigeJustificativa={exigeJustificativa(statusAtual, target)}
              executar={(fd) => updateLoteStatusAction(null, fd)}
              operacaoOffline={(j) =>
                buildLoteStatusOp(lote.id, lote.ticket, target, j)
              }
              classeContainer={clsxForm(destaqueMotor === target)}
              classeBotao={(pending) => clsxButton(target, pending)}
              dataAttrs={{
                "data-status-atual": statusAtual,
                "data-status-destino": target,
                "data-sugestao-motor": destaqueMotor === target ? "true" : "false",
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------------
// Sub-componentes
// ----------------------------------------------------------------------------

/**
 * Sugestão do motor T-14 — exibe a memória de cálculo via `<CalcPopover>`
 * (componente hifi do Design System) e o status sugerido como badge.
 *
 * Só aparece quando o motor tem insumos (teor_aferido ≠ null). Quando o motor
 * concorda com o status atual (`destaque=false`), mostramos como confirmação
 * ("dentro da tolerância"). Quando diverge (`destaque=true`), como alerta
 * ("fora da tolerância — bloqueio sugerido").
 *
 * T-105: `titulo`/`testIdSuffix` diferenciam a instância de teor da de
 * temperatura — 2 instâncias no mesmo `LoteStatusActions` não podem
 * compartilhar `data-testid` (quebraria `getByTestId` nos testes).
 */
function SugestaoMotor({
  decisao,
  destaque,
  titulo = "Sugestão pelo teor de ligante:",
  testIdSuffix = "",
}: {
  decisao: DecisaoRegra;
  destaque: boolean;
  titulo?: string;
  testIdSuffix?: string;
}) {
  return (
    <div
      className={clsxBox(destaque)}
      data-testid={`lote-status-sugestao-motor${testIdSuffix}`}
      data-sugestao-status={decisao.status}
    >
      <div className="flex items-center flex-wrap gap-2 mb-1">
        <span className="text-app-body text-lichen">{titulo}</span>
        <StatusBadge status={decisao.status} />
        <CalcPopover {...decisao.calc} />
      </div>
      <p className="text-app-label text-forest-ink">{decisao.detalhe}</p>
    </div>
  );
}

// ----------------------------------------------------------------------------
// clsx helpers — centraliza classes visuais (mantém JSX legível)
// ----------------------------------------------------------------------------

function clsxBox(destaque: boolean): string {
  return [
    "mt-2 p-3 rounded-lg border",
    destaque
      ? "border-status-warn-dot bg-status-warn-bg"
      : "border-status-ok-dot bg-status-ok-bg",
  ].join(" ");
}

function clsxForm(destacar: boolean): string {
  return [
    "p-3 rounded-lg border transition-colors",
    destacar
      ? "border-status-warn-dot bg-status-warn-bg/50 ring-2 ring-status-warn-dot/30"
      : "border-subtle bg-parchment/30",
  ].join(" ");
}

function clsxButton(target: LoteStatus, pending: boolean): string {
  // Cores do botão por categoria semântica:
  //   valido/rascunho → primário (brand)
  //   bloqueado       → danger (vermelho)
  //   liberado        → success (verde) — liberação é estado positivo
  const tone =
    target === "bloqueado"
      ? "bg-status-block-dot text-parchment hover:bg-status-block-text"
      : target === "liberado"
      ? "bg-status-ok-dot text-parchment hover:bg-status-ok-text"
      : "bg-accent-700 text-paper hover:bg-accent-900";
  return [
    "w-full sm:w-auto px-4 py-2 rounded font-sans font-semibold text-app-body",
    "transition-colors focus:outline-hidden focus:ring-2 focus:ring-offset-1 focus:ring-accent-500",
    pending ? "opacity-60 cursor-not-allowed" : "cursor-pointer",
    tone,
  ].join(" ");
}
