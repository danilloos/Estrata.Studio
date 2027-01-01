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
import { AvisoCancelado } from "@/components/cancelamento/AvisoCancelado";
import { CancelarRegistro } from "@/components/cancelamento/CancelarRegistro";
import { QuantidadeFresado } from "@/components/fresado/QuantidadeFresado";
import { explicacaoMassa, MEDIDAS_FRESAGEM, textoMassa, textoQuantidade } from "@/lib/fresado/medida";
export interface FresagemDetalheProps {
  fresagem: FresagemDetail;
  versoes: readonly AuditoriaRow[];
  podeRestaurar: boolean;
  podeCancelar: boolean;
}


export function FresagemDetalhe({ fresagem, versoes, podeRestaurar, podeCancelar }: FresagemDetalheProps) {
  const podeEscrever = usePodeEscrever();
  const router = useRouter();
  const capturarGeo = useGeoCaptura();
  const [editando, setEditando] = useState(false);
  const [medida, setMedida] = useState(fresagem.medida);
  const [quantidade, setQuantidade] = useState(String(fresagem.quantidade));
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
        fd.append("medida", medida);
        fd.append("quantidade", quantidade);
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
          <h1 className="font-display text-app-h1 text-forest-ink">
            {fresagem.rodovia} · KM {fresagem.km_inicial}–{fresagem.km_final}
          </h1>
          <p className="text-app-body text-lichen mt-1">
            {TRECHO_SENTIDO_LABEL[fresagem.sentido as keyof typeof TRECHO_SENTIDO_LABEL] ?? fresagem.sentido} ·{" "}
            {TRECHO_PISTA_LABEL[fresagem.pista as keyof typeof TRECHO_PISTA_LABEL] ?? fresagem.pista} ·{" "}
            {rotuloFaixa(fresagem.faixa)}
          </p>
        </div>
        {!editando && !fresagem.cancelado_em && (
          <div className="flex flex-wrap gap-2">
            {podeEscrever && (
              <button
                type="button"
                onClick={() => setEditando(true)}
                className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
                data-testid="fresagem-btn-editar"
              >
                <EditarIcon width={20} height={20} />
                Editar
              </button>
            )}
            {podeCancelar && (
              <CancelarRegistro
                tabela="fresagem_registro"
                id={fresagem.id}
                rotulo="Cancelar fresagem"
                titulo="Cancelar esta fresagem"
                efeito="A quantidade sai do saldo de fresado, e a fresagem não pode mais ser editada."
              />
            )}
          </div>
        )}
      </header>

      <AvisoCancelado registro={fresagem} />

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 bg-paper border border-subtle rounded-lg p-4">
        <Metric label="Data" value={formatDate(fresagem.data) ?? "—"} />
        <Metric label="Hora" value={fresagem.hora?.slice(0, 5) ?? "—"} />
        <Metric label="Empresa" value={fresagem.empreiteira_nome} />
        <Metric label="Equipamento" value={fresagem.equipamento_codigo} />
        <Metric label="Destino" value={fresagem.destino_nome} />
      </div>

      {editando ? (
        <form onSubmit={onSubmit} className="bg-paper border border-subtle rounded-lg p-6 space-y-4" data-testid="fresagem-edit-form">
          <QuantidadeFresado
            id="fresagem-edit"
            medidas={MEDIDAS_FRESAGEM}
            medida={medida}
            onMedida={setMedida}
            input={{ value: quantidade, onChange: (e) => setQuantidade(e.target.value) }}
            erro={fieldError("quantidade") ?? fieldError("medida")}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">Largura (m)</label>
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
              <label className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">Placa</label>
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
            <label className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">Observação</label>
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
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-accent-700 text-paper rounded-md font-semibold text-app-body hover:bg-accent-900/90 disabled:opacity-60 transition-colors"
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
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 bg-paper border border-subtle rounded-lg p-4">
          <Metric label="Medido" value={textoQuantidade(fresagem)} />
          <Metric label="Massa" value={textoMassa(fresagem)} dica={fresagem.massa ? explicacaoMassa(fresagem.massa) : undefined} />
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

function Metric({ label, value, dica }: { label: string; value: string; dica?: string }) {
  return (
    <div>
      <p className="text-[13px] font-semibold text-lichen">{label}</p>
      <p className="text-app-body text-forest-ink font-medium">{value}</p>
      {dica && <p className="text-app-label text-lichen mt-0.5">{dica}</p>}
    </div>
  );
}
