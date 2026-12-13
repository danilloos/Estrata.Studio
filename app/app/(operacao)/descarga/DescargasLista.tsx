"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { inputCls } from "@/components/ui/inputCls";
import { ConfirmDialog } from "@/components/ui/Dialog";
import {
  cancelarDescargaAction,
  destinoRecusadaAction,
  encerrarRecusaAction,
  ligarCargaAction,
  resolverDescargaAction,
} from "@/lib/descarga/actions";
import type { DescargaRow } from "@/lib/descarga/schema";
import {
  DESCARGA_CONFERENCIA_MOTIVO_LABEL,
  DESCARGA_LOCALIZACAO_LABEL,
  DESCARGA_STATUS_LABEL,
  MSG_PERIODO_FECHADO_CONFERENCIA,
  aceitarDependeDoPeriodo,
  isDescargaConferenciaMotivo,
  podeAceitarPendencia,
  precisaLigarCarga,
} from "@/lib/descarga/status";
import { formatDecimal, FUSO_PADRAO } from "@/lib/domain/format";

/**
 * Descargas do dia na obra + o que precisa de tratamento (T-250 fatia 6, DECISÃO-90): pendência de
 * conferência (descarga feita sem internet; gestor/admin aceita com justificativa ou cancela — carga
 * retida/cancelada/já descarregada só cancela) e recusa na pista (apontador informa o retorno à usina com
 * foto; gestor/admin encerra). Os botões seguem as permissões passadas pela página (mesmas funções das
 * actions). Sem `<form>`: cada ação monta o FormData.
 */

const BOTAO = "min-h-[48px] px-3 rounded-md font-semibold text-app-body";

function hora(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString("pt-BR", { timeZone: FUSO_PADRAO, hour: "2-digit", minute: "2-digit" });
}

function motivos(m: string[]): string {
  return m.map((x) => (isDescargaConferenciaMotivo(x) ? DESCARGA_CONFERENCIA_MOTIVO_LABEL[x] : x)).join("; ");
}

type Acao = (prev: null, fd: FormData) => Promise<{ ok: true } | { ok: false; error?: string } | null>;

function Item({ d, podeApontar, podeConferir }: { d: DescargaRow; podeApontar: boolean; podeConferir: boolean }) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [codigoCerto, setCodigoCerto] = useState("");
  const [cancelando, setCancelando] = useState(false);
  const [foto, setFoto] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pendente = d.conferenciaStatus === "pendente";
  const periodoFechado = aceitarDependeDoPeriodo(d.conferenciaMotivos);
  const recusaAberta = d.status === "recusada_pista" && !d.recusaEncerrada;

  async function executar(acao: Acao, campos: Record<string, string | File>) {
    setErro(null);
    setPending(true);
    try {
      const fd = new FormData();
      fd.set("descarga_id", d.id);
      for (const [k, v] of Object.entries(campos)) fd.set(k, v);
      const r = await acao(null, fd);
      if (!r?.ok) return setErro((r && "error" in r && r.error) || "Falha na operação.");
      setTexto("");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <li className="rounded-md border border-subtle bg-paper p-3 space-y-2 text-app-body">
      <p className="flex flex-wrap gap-x-3 items-center">
        <Link href={`/descarga/${d.id}`} aria-label={`Ver detalhe da descarga ${d.codigo}`}
          className="font-mono font-bold text-forest-ink underline min-h-[44px] inline-flex items-center">
          {d.codigo}
        </Link>
        <span>{hora(d.dataHora)}</span>
        <span>{DESCARGA_STATUS_LABEL[d.status]}</span>
        <span>{d.rodovia} km {formatDecimal(d.km, 3)} · {formatDecimal(d.temperaturaC, 1)} °C</span>
      </p>
      {d.localizacao && d.localizacao !== "conforme" && <p className="text-app-label text-status-warn-text">{DESCARGA_LOCALIZACAO_LABEL[d.localizacao]}</p>}
      {d.fotosPendentes && <p className="text-app-label text-status-warn-text">Foto pendente de envio</p>}
      {pendente && <p className="text-app-label text-status-warn-text">Pendência de conferência: {motivos(d.conferenciaMotivos)}</p>}
      {recusaAberta && (
        <p className="text-app-label text-status-block-text">
          Recusada na pista{d.recusaDestino ? " · retorno à usina informado" : " · falta informar o retorno à usina"}
        </p>
      )}

      {recusaAberta && podeApontar && !d.recusaDestino && (
        <div className="space-y-2">
          <label htmlFor={`foto-retorno-${d.id}`} className={`${BOTAO} flex items-center justify-center border border-dashed border-subtle cursor-pointer`}>
            {foto ? "Tirar de novo a foto do retorno" : "Foto do retorno à usina *"}
          </label>
          <input id={`foto-retorno-${d.id}`} type="file" accept="image/*" capture="environment" className="sr-only"
            onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
          <label htmlFor={`obs-${d.id}`} className="block text-app-label">Observação *</label>
          <textarea id={`obs-${d.id}`} rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} className={inputCls(false)} />
          <button type="button" disabled={pending || !foto} className={`${BOTAO} w-full bg-forest-ink text-paper disabled:opacity-50`}
            onClick={() => foto && void executar(destinoRecusadaAction as Acao, { observacao: texto, foto_destino: foto })}>
            Informar retorno à usina
          </button>
        </div>
      )}

      {/* 6d: descarga sem pendência — cancelar só pelo diálogo (caixa de motivo fechada até tocar). */}
      {podeConferir && !pendente && d.status === "registrada" && (
        <>
          <button type="button" disabled={pending} onClick={() => setCancelando(true)} className={`${BOTAO} border border-subtle`}>
            Cancelar descarga
          </button>
          <ConfirmDialog
            open={cancelando}
            onOpenChange={setCancelando}
            titulo={`Cancelar a descarga ${d.codigo}`}
            descricao="A descarga sai da aplicação do dia e a carga volta a aceitar descarga."
            justificativaLabel="Motivo do cancelamento"
            confirmarLabel="Confirmar cancelamento"
            cancelarLabel="Voltar"
            onConfirmar={(motivo) => executar(cancelarDescargaAction as Acao, { motivo })}
          />
        </>
      )}
      {podeConferir && (pendente || (recusaAberta && d.recusaDestino)) && (
        <div className="space-y-2">
          <label htmlFor={`just-${d.id}`} className="block text-app-label">Justificativa / motivo *</label>
          <textarea id={`just-${d.id}`} rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} className={inputCls(false)} />
          {pendente && precisaLigarCarga(d.conferenciaMotivos) && (
            <div className="flex gap-2 items-end">
              <div className="flex-1">
                <label htmlFor={`ligar-${d.id}`} className="block text-app-label">Código da carga certa</label>
                <input id={`ligar-${d.id}`} value={codigoCerto} onChange={(e) => setCodigoCerto(e.target.value)}
                  placeholder="XXXX-XXXX" className={`${inputCls(false)} min-h-[48px] font-mono uppercase`} />
              </div>
              <button type="button" disabled={pending} className={`${BOTAO} border border-subtle`}
                onClick={() => void executar(ligarCargaAction as Acao, { codigo: codigoCerto })}>
                Ligar à carga
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {pendente && podeAceitarPendencia(d.conferenciaMotivos) && (
              <button type="button" disabled={pending || periodoFechado} className={`${BOTAO} border border-subtle disabled:opacity-50`}
                aria-describedby={periodoFechado ? `periodo-${d.id}` : undefined}
                onClick={() => void executar(resolverDescargaAction as Acao, { decisao: "aceitar", justificativa: texto })}>
                Aceitar
              </button>
            )}
            {pendente && periodoFechado && (
              <p id={`periodo-${d.id}`} className="w-full text-app-label text-status-block-text">{MSG_PERIODO_FECHADO_CONFERENCIA}</p>
            )}
            {pendente && (
              <button type="button" disabled={pending} className={`${BOTAO} border border-subtle`}
                onClick={() => void executar(resolverDescargaAction as Acao, { decisao: "cancelar", justificativa: texto })}>
                Cancelar a descarga
              </button>
            )}
            {recusaAberta && d.recusaDestino && (
              <button type="button" disabled={pending} className={`${BOTAO} border border-subtle`}
                onClick={() => void executar(encerrarRecusaAction as Acao, { observacao: texto })}>
                Encerrar a recusa
              </button>
            )}
          </div>
        </div>
      )}
      {erro && <p role="alert" className="text-app-label text-status-block-text">{erro}</p>}
    </li>
  );
}

export function DescargasLista({ doDia, pendencias, podeApontar, podeConferir }: {
  doDia: DescargaRow[];
  pendencias: DescargaRow[];
  podeApontar: boolean;
  podeConferir: boolean;
}) {
  const idsPendentes = new Set(pendencias.map((p) => p.id));
  const restantes = doDia.filter((d) => !idsPendentes.has(d.id));
  return (
    <div className="space-y-5">
      {pendencias.length > 0 && (
        <section aria-label="Pendências e recusas" className="space-y-2">
          <h2 className="font-sans font-bold text-forest-ink text-lg">Pendências e recusas ({pendencias.length})</h2>
          <ul className="space-y-2">
            {pendencias.map((d) => <Item key={d.id} d={d} podeApontar={podeApontar} podeConferir={podeConferir} />)}
          </ul>
        </section>
      )}
      <section aria-label="Descargas de hoje" className="space-y-2">
        <h2 className="font-sans font-bold text-forest-ink text-lg">Descargas de hoje ({doDia.length})</h2>
        {restantes.length === 0 && pendencias.length === 0 && <p className="text-app-body text-lichen">Nenhuma descarga hoje nesta obra.</p>}
        <ul className="space-y-2">
          {restantes.map((d) => <Item key={d.id} d={d} podeApontar={podeApontar} podeConferir={podeConferir} />)}
        </ul>
      </section>
    </div>
  );
}
