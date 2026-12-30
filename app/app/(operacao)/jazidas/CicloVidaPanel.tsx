"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { StatusBadge, type StatusBadgeStatus } from "@/components/ui/StatusBadge";
import { PONTO_ETAPAS, PONTO_ETAPA_LABEL, type PontoEtapa } from "@/lib/jazida/schema";
import {
  ETAPA_STATUS,
  ETAPA_STATUS_LABEL,
  type EtapaStatus,
  type EvidenciaStatusRow,
  type JazidaEtapaRow,
} from "@/lib/jazida_ciclo/schema";
import { computeChecklistEtapa, SITUACAO_LABEL } from "@/lib/jazida_ciclo/checklist";
import { SalvarIcon } from "@/components/icons/acao";
import {
  criarEtapaAction,
  atualizarEtapaAction,
  liberarEtapaAction,
  type EtapaActionState,
} from "./ciclo_actions";

/**
 * CicloVidaPanel (T-122a) — timeline das 4 etapas de investigação
 * (procedimento de investigação de jazidas) + checklist automático (catálogo T-119) + gate de
 * liberação (mig 0063: `liberado_por` congela a etapa pra edição de membro).
 *
 * Cada etapa é uma revisão ATIVA (`ativa=true`) de `jazida_etapa` — revisões
 * anteriores não aparecem aqui (histórico fica na trilha de auditoria).
 *
 * Matriz de evidências editável e NCs CRUD ficam para o T-122b — este painel
 * só LÊ o status das evidências para calcular o checklist (`evidencias` é
 * `EvidenciaStatusRow[]`, sem mutação aqui).
 */
export interface CicloVidaPanelProps {
  jazidaId: string;
  etapas: JazidaEtapaRow[];
  evidencias: EvidenciaStatusRow[];
  isAdmin: boolean;
}

export function CicloVidaPanel({ jazidaId, etapas, evidencias, isAdmin }: CicloVidaPanelProps) {
  const etapaPorChave = new Map(etapas.map((e) => [e.etapa, e]));

  return (
    <section className="space-y-3" aria-label="Ciclo de vida da jazida" data-testid="ciclo-vida-panel">
      <h2 className="font-display text-app-card text-forest-ink">Ciclo de vida</h2>
      <ol className="space-y-3 list-none p-0 m-0">
        {PONTO_ETAPAS.map((etapa) => (
          <li key={etapa}>
            <EtapaCard
              jazidaId={jazidaId}
              etapa={etapa}
              row={etapaPorChave.get(etapa) ?? null}
              evidencias={evidencias}
              isAdmin={isAdmin}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

function badgeStatus(row: JazidaEtapaRow | null): StatusBadgeStatus {
  if (!row) return "nao_iniciada";
  return row.status;
}

function EtapaCard({
  jazidaId,
  etapa,
  row,
  evidencias,
  isAdmin,
}: {
  jazidaId: string;
  etapa: PontoEtapa;
  row: JazidaEtapaRow | null;
  evidencias: EvidenciaStatusRow[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const podeEscrever = usePodeEscrever();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<EtapaActionState | null>(null);
  const [status, setStatus] = useState<EtapaStatus>(row?.status ?? "em_andamento");
  const [dataInicio, setDataInicio] = useState(row?.data_inicio ?? "");
  const [dataConclusao, setDataConclusao] = useState(row?.data_conclusao ?? "");
  const [observacao, setObservacao] = useState(row?.observacao ?? "");

  const checklist = computeChecklistEtapa(etapa, evidencias);
  const liberada = row?.liberada_em != null;

  function iniciarEtapa() {
    setPending(true);
    void (async () => {
      try {
        const result = await criarEtapaAction({
          jazida_id: jazidaId,
          etapa,
          status: "em_andamento",
          data_inicio: null,
          data_conclusao: null,
          observacao: null,
        });
        setState(result);
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!row) return;
    setPending(true);
    void (async () => {
      try {
        const result = await atualizarEtapaAction(row.id, jazidaId, {
          jazida_id: jazidaId,
          etapa,
          status,
          data_inicio: dataInicio,
          data_conclusao: dataConclusao,
          observacao,
        });
        setState(result);
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  function onLiberar() {
    if (!row) return;
    setPending(true);
    void (async () => {
      try {
        const result = await liberarEtapaAction(row.id, jazidaId);
        setState(result);
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div
      className="rounded-card bg-paper elev-lattice p-4 space-y-3"
      data-testid={`etapa-card-${etapa}`}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-sans font-semibold text-forest-ink text-app-body">
          {PONTO_ETAPA_LABEL[etapa]}
        </h3>
        <StatusBadge status={badgeStatus(row)} />
      </div>

      <p
        className="text-app-label text-lichen"
        data-testid={`checklist-resumo-${etapa}`}
      >
        {checklist.resumo.atendidos}/{checklist.resumo.verificaveis} atendidos
        {checklist.resumo.pendencias > 0 && (
          <span className="text-status-warn-dot ml-1.5">
            · {checklist.resumo.pendencias} pendência(s)
          </span>
        )}
        {checklist.resumo.manuais > 0 && (
          <span className="ml-1.5">· {checklist.resumo.manuais} de verificação manual</span>
        )}
      </p>

      {checklist.resumo.pendencias > 0 && (
        <details className="text-app-label text-lichen">
          <summary className="cursor-pointer text-forest-ink">Ver pendências</summary>
          <ul className="mt-1.5 space-y-1 pl-4 list-disc">
            {checklist.linhas
              .filter((l) => !l.condicional && l.itemKeys.length > 0 && l.situacao !== "atendido")
              .map((l) => (
                <li key={l.requisito}>
                  {l.requisito} — {SITUACAO_LABEL[l.situacao]}
                </li>
              ))}
          </ul>
        </details>
      )}

      {!podeEscrever && !liberada ? (
        <p className="text-app-label text-lichen" data-testid={`etapa-leitura-${etapa}`}>
          {row ? `Etapa em ${ETAPA_STATUS_LABEL[row.status].toLowerCase()}.` : "Etapa não iniciada."}
        </p>
      ) : !row ? (
        <button
          type="button"
          onClick={iniciarEtapa}
          disabled={pending}
          data-testid={`iniciar-etapa-${etapa}`}
          className="text-caption text-accent-700 underline disabled:opacity-60"
        >
          {pending ? "Iniciando…" : "Iniciar etapa"}
        </button>
      ) : liberada ? (
        <p className="text-app-label text-lichen" data-testid={`liberada-${etapa}`}>
          Liberada em {new Date(row.liberada_em as string).toLocaleDateString("pt-BR")}.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="flex flex-col gap-1 text-app-label text-lichen">
              Status
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as EtapaStatus)}
                disabled={pending}
                className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
              >
                {ETAPA_STATUS.map((s) => (
                  <option key={s} value={s}>
                    {ETAPA_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-app-label text-lichen">
              Início
              <input
                type="date"
                value={dataInicio ?? ""}
                onChange={(e) => setDataInicio(e.target.value)}
                disabled={pending}
                className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-app-label text-lichen">
              Conclusão
              <input
                type="date"
                value={dataConclusao ?? ""}
                onChange={(e) => setDataConclusao(e.target.value)}
                disabled={pending}
                className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-app-label text-lichen">
            Observação
            <textarea
              value={observacao ?? ""}
              onChange={(e) => setObservacao(e.target.value)}
              disabled={pending}
              rows={2}
              className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
            />
          </label>

          {state && !state.ok && (
            <p role="alert" className="text-app-label text-status-block-dot">
              {state.error}
            </p>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-accent-700 underline disabled:opacity-60"
            >
              <SalvarIcon width={16} height={16} />
              {pending ? "Salvando…" : "Salvar"}
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={onLiberar}
                disabled={pending}
                data-testid={`liberar-${etapa}`}
                className="text-caption text-forest-ink underline disabled:opacity-60"
              >
                Liberar etapa
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
