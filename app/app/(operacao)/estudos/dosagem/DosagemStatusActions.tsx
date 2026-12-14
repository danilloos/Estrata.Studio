"use client";

import { StatusBadge } from "@/components/ui/StatusBadge";
import { StatusTransicao } from "@/components/ui/StatusTransicao";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import {
  DOSAGEM_TRANSICOES,
  DOSAGEM_ACAO_LABEL,
  exigeJustificativaDosagem,
  isDosagemStatus,
  type DosagemStatus,
} from "@/lib/projeto_dosagem/status";
import { updateDosagemStatusAction } from "./actions";
import type { DosagemDetalhe } from "@/lib/projeto_dosagem/schema";

/**
 * DosagemStatusActions (P4) — bloco "Status da dosagem" no Detalhe.
 * Espelha `LoteStatusActions` sem fila offline (dosagem é conteúdo de
 * escritório, não captura de campo) e sem sugestão de motor (não existe
 * motor de regras pra dosagem). `aprovado`/`obsoleto` exigem justificativa
 * → `ConfirmDialog`; `valido` é transição direta → form simples.
 */
export interface DosagemStatusActionsProps {
  dosagem: DosagemDetalhe;
  /** `podeAprovarDosagem()` (admin do cliente; lib/auth.ts, migration 0161): sem isso a ação "aprovar" some. */
  podeAprovar: boolean;
}

export function DosagemStatusActions({ dosagem, podeAprovar }: DosagemStatusActionsProps) {
  const statusAtual: DosagemStatus = isDosagemStatus(dosagem.status) ? dosagem.status : "rascunho";
  const permitted = DOSAGEM_TRANSICOES[statusAtual].filter((t) => t !== "aprovado" || podeAprovar);
  const podeEscrever = usePodeEscrever();

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="dosagem-detalhe-status-actions"
      aria-label="Status da dosagem"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
        Status da dosagem
      </h2>

      <div className="flex items-center gap-2 mb-3">
        <span className="text-app-body text-lichen">Status atual:</span>
        <StatusBadge status={statusAtual} />
        {dosagem.aprovado_em && (
          <span className="text-app-label text-mist">
            aprovada em {new Date(dosagem.aprovado_em).toLocaleDateString("pt-BR")}
          </span>
        )}
      </div>

      {!podeEscrever ? null : permitted.length === 0 ? (
        <div
          className="mt-4 py-4 px-4 bg-parchment/50 rounded-lg text-app-body text-lichen"
          data-testid="dosagem-status-terminal"
        >
          Dosagem obsoleta — não recebe mais transições.
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3" data-testid="dosagem-status-acoes">
          {permitted.map((target) => (
            <StatusTransicao
              key={target}
              target={target}
              label={DOSAGEM_ACAO_LABEL[target]}
              testPrefix="dosagem-status"
              campos={{ id: dosagem.id }}
              exigeJustificativa={exigeJustificativaDosagem(target)}
              executar={(fd) => updateDosagemStatusAction(null, fd)}
              classeContainer="p-3 rounded-lg border border-subtle bg-parchment/30"
              classeBotao={(pending) => clsxButton(target, pending)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function clsxButton(target: DosagemStatus, pending: boolean): string {
  const tone =
    target === "obsoleto"
      ? "bg-status-block-dot text-parchment hover:bg-status-block-text"
      : target === "aprovado"
      ? "bg-status-ok-dot text-parchment hover:bg-status-ok-text"
      : "bg-accent-500 text-parchment hover:bg-accent-700";
  return [
    "w-full sm:w-auto px-4 py-2 rounded font-sans font-semibold text-app-body",
    "transition-colors focus:outline-hidden focus:ring-2 focus:ring-offset-1 focus:ring-accent-500",
    pending ? "opacity-60 cursor-not-allowed" : "cursor-pointer",
    tone,
  ].join(" ");
}
