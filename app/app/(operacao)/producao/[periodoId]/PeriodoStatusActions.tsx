"use client";

import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { StatusTransicao } from "@/components/ui/StatusTransicao";
import {
  PERIODO_TRANSICOES,
  PERIODO_ACAO_LABEL,
  PERIODO_MEDICAO_STATUS_LABEL,
  periodoMedicaoToBadgeStatus,
  exigeJustificativaPeriodo,
  JUSTIFICATIVA_MIN,
  type PeriodoMedicaoStatus,
} from "@/lib/trecho/status";
import { updatePeriodoStatusAction } from "./actions";
import type { PeriodoMedicaoDetalhe } from "@/lib/trecho/periodo/schema";
import { buildPeriodoStatusOp } from "@/lib/offline/queue";
import { periodoTransicaoSoOnline } from "@/lib/offline/protocol";
import { formatTimestamp } from "@/lib/domain/format";

/**
 * PeriodoStatusActions (T-29.B) — bloco "Status do período" no Detalhe.
 *
 * Client Component (precisa de `useTransition` para chamar a Server Action
 * `updatePeriodoStatusAction(prev, formData)` e surfacer erros inline — mesmo
 * pattern de `LoteStatusActions` em lotes/[id]/).
 *
 * Estrutura:
 *   ┌─ Status do período ───────────────────────────────────┐
 *   │ Status atual: [Aberto]                                │
 *   │                                                        │
 *   │ [Iniciar fechamento]  [Fechar período ▲]  [Cancelar ▲]│
 *   │   ↑ sem justificativa   ↑ ConfirmDialog     ↑ ConfirmDialog│
 *   │                       [Reabrir período ▲]              │
 *   │                          ↑ ConfirmDialog                │
 *   └────────────────────────────────────────────────────────┘
 *
 * Máquina de transições (`PERIODO_TRANSICOES` em lib/trecho/status.ts):
 *   aberto         → [em_fechamento, fechado, cancelado]
 *   em_fechamento  → [aberto, fechado, cancelado]
 *   fechado        → [aberto, cancelado]  (aberto = reabrir: só admin/gestor, `podeReabrir`;
 *                                          justificativa gravada no banco, nunca pela fila offline)
 *   cancelado      → []             (terminal)
 *
 * `cancelado` é terminal: renderizamos mensagem informativa em vez de botões.
 *
 * Quando o período está em status não-`aberto`, o form de produção externo
 * (`ProducaoFormPanel`) é desabilitado via `page.tsx`. Este bloco é
 * independente — fica habilitado para o gestor decidir a transição.
 *
 * Gate de permissão: a action `updatePeriodoStatusAction` valida
 * `requireActiveObra` + RLS `pm_update` exige `is_tenant_admin() OR
 * user_is_gestor_for_obra(obra_id)`. Usuário sem permissão recebe erro
 * server-side ("Acesso negado: você não tem permissão nesta obra.").
 */
export interface PeriodoStatusActionsProps {
  periodo: PeriodoMedicaoDetalhe;
  /** T-272 F7: `podeReabrirPeriodo` (lib/auth.ts), calculado na página. Sem ele, o fechado só mostra Cancelar. */
  podeReabrir?: boolean;
  /** T-272 F8: aplicações abertas do período. Com `aberto` e > 0, as ações que saem de `aberto` ficam desabilitadas. */
  aplicacoesAbertas?: number;
  /** `podeVerValor` (lib/auth.ts), calculado na página. Sem ele, o valor acumulado não aparece. */
  podeVerValor?: boolean;
  /** Lançamentos do período sem valor em reais (contados na página, só para quem vê valor). Avisa na confirmação de fechar; não bloqueia. */
  lancamentosSemValor?: number;
}

export function PeriodoStatusActions({ periodo, podeReabrir = false, aplicacoesAbertas = 0, podeVerValor = false, lancamentosSemValor = 0 }: PeriodoStatusActionsProps) {
  const statusAtual: PeriodoMedicaoStatus = periodo.status;
  const avisoSemValor =
    podeVerValor && lancamentosSemValor > 0
      ? ` ${lancamentosSemValor} ${lancamentosSemValor === 1 ? "lançamento sem valor" : "lançamentos sem valor"} em reais. O valor acumulado do período não conta esses lançamentos.`
      : "";
  const bloqueado = statusAtual === "aberto" && aplicacoesAbertas > 0;
  const permitted = PERIODO_TRANSICOES[statusAtual].filter(
    (t) => podeReabrir || !(statusAtual === "fechado" && t === "aberto")
  );
  const podeEscrever = usePodeEscrever();

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="periodo-status-actions"
      aria-label="Status do período"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
        Status do período
      </h2>

      {/* Linha 1: status atual */}
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <span className="text-app-body text-lichen">Status atual:</span>
        <StatusBadge
          status={periodoMedicaoToBadgeStatus(statusAtual)}
          label={PERIODO_MEDICAO_STATUS_LABEL[statusAtual]}
        />
        {periodo.fechado_em && (
          <span className="text-app-label text-lichen">
            · fechado em {formatTimestamp(periodo.fechado_em)}
          </span>
        )}
        {podeVerValor && periodo.valor_acumulado !== null && (
          <span className="text-app-label text-lichen">
            · valor acumulado R${" "}
            {periodo.valor_acumulado.toLocaleString("pt-BR", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        )}
      </div>

      {/* Linha 2: formas de transição (ou mensagem de estado terminal) */}
      {!podeEscrever ? null : permitted.length === 0 ? (
        <div
          className="mt-4 py-4 px-4 bg-parchment rounded-lg text-app-body text-lichen"
          data-testid="periodo-status-terminal"
        >
          Período cancelado — estado terminal. Nenhuma transição disponível.
        </div>
      ) : (
        <div
          className="mt-4 flex flex-col gap-3"
          data-testid="periodo-status-acoes"
        >
          {bloqueado && (
            <p
              role="status"
              className="bg-status-warn-bg text-status-warn-text text-app-body rounded-md px-3 py-2"
              data-testid="periodo-status-bloqueio"
            >
              {MSG_BLOQUEIO}
            </p>
          )}
          {permitted.map((target) =>
            bloqueado ? (
              <div key={target} className={clsxForm(target)}>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  data-testid={`periodo-status-button-${target}`}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded font-sans font-semibold text-app-body bg-subtle text-lichen opacity-60 cursor-not-allowed"
                >
                  {PERIODO_ACAO_LABEL[target]}
                </button>
              </div>
            ) : (
            <StatusTransicao
              key={target}
              target={target}
              label={PERIODO_ACAO_LABEL[target]}
              testPrefix="periodo-status"
              campos={{ periodoId: periodo.id }}
              exigeJustificativa={exigeJustificativaPeriodo(statusAtual, target)}
              justificativaMin={JUSTIFICATIVA_MIN}
              descricao={target === "fechado" ? DESCRICAO_DIALOGO[target] + avisoSemValor : DESCRICAO_DIALOGO[target]}
              executar={(fd) => updatePeriodoStatusAction(null, fd)}
              operacaoOffline={
                // T-272 F7 (DECISÃO-109): transição só online (reabrir fechado) não vai para a fila.
                periodoTransicaoSoOnline(statusAtual, target)
                  ? undefined
                  : (j) => buildPeriodoStatusOp(periodo.id, periodo.mes_referencia, target, j)
              }
              classeContainer={clsxForm(target)}
              classeBotao={(pending) => clsxButton(target, pending)}
              dataAttrs={{
                "data-status-atual": statusAtual,
                "data-status-destino": target,
              }}
            />
            )
          )}
        </div>
      )}
    </section>
  );
}

const MSG_BLOQUEIO =
  "O período tem aplicação aberta: informe a área e feche cada aplicação (lista abaixo) para poder iniciar o fechamento, fechar ou cancelar o período.";

// Aviso do diálogo por destino: só diz "não pode ser desfeita" onde é verdade.
// Reabrir e fechar se desfazem (o gestor/admin reabre); cancelar é estado terminal.
const DESCRICAO_DIALOGO: Record<PeriodoMedicaoStatus, string> = {
  aberto: "A reabertura fica registrada na trilha de auditoria, com a justificativa.",
  em_fechamento: "Ação registrada com justificativa técnica.",
  fechado:
    "O fechamento fica registrado com a justificativa. O gestor ou o admin pode reabrir o período depois.",
  cancelado: "Ação registrada com justificativa técnica — não pode ser desfeita.",
};

// ----------------------------------------------------------------------------
// Sub-componentes
// ----------------------------------------------------------------------------

// ----------------------------------------------------------------------------
// clsx helpers — centraliza classes visuais (mantém JSX legível)
// ----------------------------------------------------------------------------

function clsxForm(target: PeriodoMedicaoStatus): string {
  // Container visual por categoria semântica do destino:
  //   cancelado        → danger (vermelho suave — ação destrutiva)
  //   fechado          → success (verde suave — fechamento é meta positiva)
  //   em_fechamento    → attention (amarelo suave — intermédio)
  //   aberto (reabrir) → neutral (cinza — reverte decisão)
  const tone =
    target === "cancelado"
      ? "border-status-block-dot/40 bg-status-block-bg/30"
      : target === "fechado"
      ? "border-status-ok-dot/40 bg-status-ok-bg/30"
      : target === "em_fechamento"
      ? "border-status-warn-dot/40 bg-status-warn-bg/30"
      : "border-subtle bg-parchment/30";
  return ["p-3 rounded-lg border transition-colors", tone].join(" ");
}

function clsxButton(
  target: PeriodoMedicaoStatus,
  pending: boolean
): string {
  // Cores do botão por categoria semântica:
  //   cancelado        → danger (vermelho) — ação destrutiva
  //   fechado          → success (verde)   — fechamento é meta positiva
  //   em_fechamento    → brand (azul)      — ação neutra de processo
  //   aberto (reabrir) → gray (cinza)      — reverte decisão
  const tone =
    target === "cancelado"
      ? "bg-status-block-dot text-parchment hover:bg-status-block-text"
      : target === "fechado"
      ? "bg-status-ok-dot text-parchment hover:bg-status-ok-text"
      : target === "em_fechamento"
      ? "bg-accent-700 text-paper hover:bg-accent-900"
      : "bg-lichen text-parchment hover:bg-forest-ink";
  return [
    "w-full sm:w-auto px-4 py-2 rounded font-sans font-semibold text-app-body",
    "transition-colors focus:outline-hidden focus:ring-2 focus:ring-offset-1 focus:ring-accent-500",
    pending ? "opacity-60 cursor-not-allowed" : "cursor-pointer",
    tone,
  ].join(" ");
}

