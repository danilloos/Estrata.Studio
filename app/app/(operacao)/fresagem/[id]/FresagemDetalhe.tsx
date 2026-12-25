"use client";

import { EditarIcon, SalvarIcon } from "@/components/icons/acao";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { HistoricoVersoes } from "@/components/auditoria/HistoricoVersoes";
import { useGeoCaptura } from "@/lib/hooks/useGeoCaptura";
import { FUSO_PADRAO, formatDate, formatTimestamp } from "@/lib/domain/format";
import { TRECHO_SENTIDO_LABEL, TRECHO_PISTA_LABEL, rotuloFaixa } from "@/lib/trecho/status";
import type { FresagemDetail } from "@/lib/fresagem/schema";
import type { AuditoriaRow } from "@/lib/admin/schema";
import { atualizarFresagemAction, type FresagemActionState } from "../actions";

import { inputCls } from "@/components/ui/inputCls";
export interface FresagemDetalheProps {
  fresagem: FresagemDetail;
  versoes: readonly AuditoriaRow[];
  podeRestaurar: boolean;
}


export function FresagemDetalhe({ fresagem, versoes, podeRestaurar }: FresagemDetalheProps) {
  const podeEscrever = usePodeEscrever();
  const router = useRouter();
  const capturarGeo = useGeoCaptura();
  const [editando, setEditando] = useState(false);
  const [volume, setVolume] = useState(String(fresagem.volume_m3));
  const [largura, setLargura] = useState(String(fresagem.largura_m));
  const [placa, setPlaca] = useState(fresagem.placa_caminhao);
  const [observacao, setObservacao] = useState(fresagem.observacao ?? "");
  const [state, setState] = useState<FresagemActionState>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) => (state && !state.ok ? state.fieldErrors?.[field] : undefined);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const geo = await capturarGeo();
        const fd = new FormData();
        fd.append("id", fresagem.id);
        fd.append("volume_m3", volume);
        fd.append("largura_m", largura);
        fd.append("placa_caminhao", placa);
        if (observacao) fd.append("observacao", observacao);
        if (geo.lat != null) fd.append("capturado_lat", String(geo.lat));
        if (geo.lng != null) fd.append("capturado_lng", String(geo.lng));

        const result = await atualizarFresagemAction(null, fd);
        setState(result);
        if (result?.ok) {
          setEditando(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="p-6 max-w-[1000px] mx-auto space-y-5" data-testid="fresagem-detalhe" data-fresagem-id={fresagem.id}>
      <header className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-sans font-bold text-forest-ink text-2xl">
            {fresagem.rodovia} · KM {fresagem.km_inicial}–{fresagem.km_final}
          </h1>
          <p className="text-app-body text-lichen mt-1">
            {TRECHO_SENTIDO_LABEL[fresagem.sentido as keyof typeof TRECHO_SENTIDO_LABEL] ?? fresagem.sentido} ·{" "}
            {TRECHO_PISTA_LABEL[fresagem.pista as keyof typeof TRECHO_PISTA_LABEL] ?? fresagem.pista} ·{" "}
            {rotuloFaixa(fresagem.faixa)}
          </p>
        </div>
        {!editando && podeEscrever && (
          <button
            type="button"
            onClick={() => setEditando(true)}
            className="inline-flex items-center gap-2 px-4 py-2 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors"
            data-testid="fresagem-btn-editar"
          >
            <EditarIcon width={20} height={20} />
            Editar
          </button>
        )}
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 bg-paper border border-subtle rounded-lg p-4">
        <Metric label="Data" value={formatDate(fresagem.data) ?? "—"} />
        <Metric label="Hora" value={fresagem.hora?.slice(0, 5) ?? "—"} />
        <Metric label="Empresa" value={fresagem.empreiteira_nome} />
        <Metric label="Equipamento" value={fresagem.equipamento_codigo} />
        <Metric label="Destino" value={fresagem.destino_nome} />
      </div>

      {editando ? (
        <form onSubmit={onSubmit} className="bg-paper border border-subtle rounded-lg p-6 space-y-4" data-testid="fresagem-edit-form">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Volume (m³)</label>
              <input
                type="number"
                step="0.01"
                value={volume}
                onChange={(e) => setVolume(e.target.value)}
                className={inputCls(!!fieldError("volume_m3"))}
                data-testid="fresagem-edit-volume"
              />
              {fieldError("volume_m3") && <p className="text-app-label text-status-block-text mt-1">{fieldError("volume_m3")}</p>}
            </div>
            <div>
              <label className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Largura (m)</label>
              <input
                type="number"
                step="0.01"
                value={largura}
                onChange={(e) => setLargura(e.target.value)}
                className={inputCls(!!fieldError("largura_m"))}
                data-testid="fresagem-edit-largura"
              />
              {fieldError("largura_m") && <p className="text-app-label text-status-block-text mt-1">{fieldError("largura_m")}</p>}
            </div>
            <div>
              <label className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Placa</label>
              <input
                value={placa}
                onChange={(e) => setPlaca(e.target.value)}
                className={inputCls(!!fieldError("placa_caminhao"))}
                data-testid="fresagem-edit-placa"
              />
              {fieldError("placa_caminhao") && <p className="text-app-label text-status-block-text mt-1">{fieldError("placa_caminhao")}</p>}
            </div>
          </div>
          <div>
            <label className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Observação</label>
            <textarea
              rows={3}
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              className={inputCls(false)}
              data-testid="fresagem-edit-observacao"
            />
          </div>
          {state && !state.ok && state.error && (
            <p className="text-app-body text-status-block-text" role="alert" data-testid="fresagem-edit-error">{state.error}</p>
          )}
          <div className="flex gap-3">
            <button
              type="submit"
              disabled={pending}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-forest-ink text-parchment rounded-md font-semibold text-app-body hover:bg-forest-ink-hover/90 disabled:opacity-60 transition-colors"
              data-testid="fresagem-edit-salvar"
            >
              <SalvarIcon width={20} height={20} />
              {pending ? "Salvando…" : "Salvar"}
            </button>
            <button
              type="button"
              onClick={() => setEditando(false)}
              className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors"
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-paper border border-subtle rounded-lg p-4">
          <Metric label="Volume" value={`${fresagem.volume_m3.toLocaleString("pt-BR")} m³`} />
          <Metric label="Largura" value={`${fresagem.largura_m.toLocaleString("pt-BR")} m`} />
          <Metric label="Placa" value={fresagem.placa_caminhao} />
          <Metric label="Observação" value={fresagem.observacao ?? "—"} />
        </div>
      )}

      <HistoricoVersoes
        entidadeTipo="fresagem_registro"
        entidadeId={fresagem.id}
        versoes={versoes}
        podeRestaurar={podeRestaurar}
        path={`/fresagem/${fresagem.id}`}
      />

      <footer className="text-app-label text-lichen">
        Cadastrado em {formatTimestamp(fresagem.criado_em, FUSO_PADRAO)}
        {fresagem.criado_por_nome ? ` por ${fresagem.criado_por_nome}` : ""} · atualizado em{" "}
        {formatTimestamp(fresagem.atualizado_em, FUSO_PADRAO)}
      </footer>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide font-semibold text-lichen">{label}</p>
      <p className="text-app-body text-forest-ink font-medium">{value}</p>
    </div>
  );
}
