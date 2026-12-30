"use client";

import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { StatusBadge, type StatusBadgeStatus } from "@/components/ui/StatusBadge";
import {
  NC_SEVERIDADES,
  NC_SEVERIDADE_LABEL,
  NC_STATUS,
  NC_STATUS_LABEL,
  type JazidaNcRow,
  type NcSeveridade,
  type NcStatus,
} from "@/lib/jazida_ciclo/schema";
import { criarNcAction, atualizarNcAction, type NcActionState } from "./ciclo_actions";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * NcsPanel (T-122b) — CRUD de não conformidades sobre `jazida_nc` (mig 0063).
 *
 * Sem exclusão física — o ciclo de vida de uma NC é `aberta` →
 * `justificada`/`resolvida`, nunca desaparece (mesma decisão de `LOTE_TRANSICOES`:
 * histórico de decisão é dado, não lixo).
 */
export interface NcsPanelProps {
  jazidaId: string;
  ncs: JazidaNcRow[];
}

const NC_STATUS_BADGE: Readonly<Record<NcStatus, StatusBadgeStatus>> = Object.freeze({
  aberta: "pendente",
  justificada: "atencao",
  resolvida: "conforme",
});

export function NcsPanel({ jazidaId, ncs }: NcsPanelProps) {
  const podeEscrever = usePodeEscrever();
  const [criando, setCriando] = useState(false);

  return (
    <section className="space-y-3" aria-label="Não conformidades" data-testid="ncs-panel">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-app-card text-forest-ink">Não conformidades</h2>
        {!criando && podeEscrever && (
          <button
            type="button"
            onClick={() => setCriando(true)}
            data-testid="nova-nc-abrir"
            className="text-caption text-accent-700 underline"
          >
            + Nova NC
          </button>
        )}
      </div>

      {criando && (
        <NovaNcForm jazidaId={jazidaId} onFechar={() => setCriando(false)} />
      )}

      {ncs.length === 0 ? (
        <div className="rounded-card bg-paper elev-lattice p-6 text-center">
          <p className="text-app-body text-lichen">Nenhuma NC registrada.</p>
        </div>
      ) : (
        <ul className="space-y-2.5 list-none p-0 m-0">
          {ncs.map((nc) => (
            <li key={nc.id}>
              <NcCard jazidaId={jazidaId} nc={nc} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NovaNcForm({ jazidaId, onFechar }: { jazidaId: string; onFechar: () => void }) {
  const router = useRouter();
  const [severidade, setSeveridade] = useState<NcSeveridade>("menor");
  const [descricao, setDescricao] = useState("");
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<NcActionState | null>(null);

  function onSalvar() {
    setPending(true);
    void (async () => {
      try {
        const result = await criarNcAction({
          jazida_id: jazidaId,
          severidade,
          item_key: null,
          descricao,
          status: "aberta",
          justificativa: null,
          rastreabilidade: null,
        });
        setState(result);
        if (result.ok) {
          router.refresh();
          onFechar();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="rounded-card bg-paper elev-lattice p-4 space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-2.5">
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Severidade
          <select
            value={severidade}
            onChange={(e) => setSeveridade(e.target.value as NcSeveridade)}
            disabled={pending}
            className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
          >
            {NC_SEVERIDADES.map((s) => (
              <option key={s} value={s}>
                {NC_SEVERIDADE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Descrição
          <textarea
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            disabled={pending}
            rows={2}
            data-testid="nova-nc-descricao"
            className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
          />
        </label>
      </div>
      {state && !state.ok && (
        <p role="alert" className="text-app-label text-status-block-dot">
          {state.error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onSalvar}
          disabled={pending || !descricao.trim()}
          data-testid="nova-nc-salvar"
          className="inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-accent-700 underline disabled:opacity-60"
        >
          <SalvarIcon width={16} height={16} />
          {pending ? "Salvando…" : "Salvar"}
        </button>
        <button
          type="button"
          onClick={onFechar}
          disabled={pending}
          className="text-caption text-lichen underline disabled:opacity-60"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}

function NcCard({ jazidaId, nc }: { jazidaId: string; nc: JazidaNcRow }) {
  const podeEscrever = usePodeEscrever();
  const router = useRouter();
  const [status, setStatus] = useState<NcStatus>(nc.status);
  const [justificativa, setJustificativa] = useState(nc.justificativa ?? "");
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<NcActionState | null>(null);

  function onSalvar() {
    setPending(true);
    void (async () => {
      try {
        const result = await atualizarNcAction(nc.id, jazidaId, {
          jazida_id: jazidaId,
          severidade: nc.severidade,
          item_key: nc.item_key,
          descricao: nc.descricao,
          status,
          justificativa: status === "justificada" ? justificativa : null,
          rastreabilidade: nc.rastreabilidade,
        });
        setState(result);
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="rounded-card bg-paper elev-lattice p-4 space-y-2">
      <p className="text-app-body text-forest-ink">{nc.descricao}</p>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-app-label text-lichen">{NC_SEVERIDADE_LABEL[nc.severidade]}</span>
        <StatusBadge status={NC_STATUS_BADGE[nc.status]} label={NC_STATUS_LABEL[nc.status]} />
      </div>

      {podeEscrever && (
      <div className="flex items-center gap-2 flex-wrap">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as NcStatus)}
          disabled={pending}
          data-testid={`nc-status-${nc.id}`}
          className="border border-data rounded-input px-2 py-1.5 text-app-label text-forest-ink"
        >
          {NC_STATUS.map((s) => (
            <option key={s} value={s}>
              {NC_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        {status === "justificada" && (
          <input
            type="text"
            value={justificativa}
            onChange={(e) => setJustificativa(e.target.value)}
            disabled={pending}
            placeholder="Justificativa"
            data-testid={`nc-justificativa-${nc.id}`}
            className="border border-data rounded-input px-2 py-1.5 text-app-label text-forest-ink flex-1 min-w-40"
          />
        )}
        <button
          type="button"
          onClick={onSalvar}
          disabled={pending}
          data-testid={`nc-salvar-${nc.id}`}
          className="inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-accent-700 underline disabled:opacity-60"
        >
          <SalvarIcon width={16} height={16} />
          {pending ? "…" : "Salvar"}
        </button>
      </div>
      )}
      {state && !state.ok && (
        <p role="alert" className="text-app-label text-status-block-dot">
          {state.error}
        </p>
      )}
    </div>
  );
}
