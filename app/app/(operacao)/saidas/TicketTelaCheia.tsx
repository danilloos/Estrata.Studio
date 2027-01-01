"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { TicketCarga } from "@/components/carga/TicketCarga";
import { RecebidoDepoisDaParada } from "@/components/obras/RecebidoDepoisDaParada";
import type { LancamentoAtrasado } from "@/lib/obra/atraso_queries";
import { inputCls } from "@/components/ui/inputCls";
import {
  cancelarSaidaAction,
  destinoRetidaAction,
  encerrarRetencaoAction,
  resolverConferenciaAction,
  type SimplesState,
} from "@/lib/carga/actions";
import { CONFERENCIA_MOTIVO_LABEL, CONFERENCIA_STATUS_LABEL } from "@/lib/carga/status";
import { reduzirFoto } from "@/lib/caminhao/reduzirFoto";
import { formatDecimal, formatKm, FUSO_PADRAO } from "@/lib/domain/format";
import { formatarPlaca } from "@/lib/domain/placa";
import { linkWhatsapp } from "@/lib/domain/telefone";
import { mensagemMotorista } from "@/lib/domain/carga/ticket";
import type { SaidaDetalhe } from "@/lib/carga/queries";

/**
 * Ticket em tela cheia depois de gravar a saída (T-250 fatia 4a, L29): "Compartilhar"
 * (Web Share API; sem ela, copia o link), "Enviar ao motorista" (wa.me, DECISÃO-79) e,
 * conforme o status, cancelar (emitida), indicar o destino (retida) e encerrar a retenção.
 * Sem "Imprimir" (fatia 8).
 */
export interface TicketTelaCheiaProps {
  detalhe: SaidaDetalhe;
  url: string;
  voltar: string;
  podeRegistrar: boolean;
  podeEncerrar: boolean;
  /** Fatia 5 (DECISÃO-83): gestor/admin resolve a pendência de conferência (`podeResolverConferencia`). */
  podeResolver?: boolean;
  /** Saída feita sem internet antes da parada da obra e recebida depois. */
  atraso?: LancamentoAtrasado | null;
}

const BOTAO = "w-full min-h-[56px] rounded-md font-semibold text-app-body";

export function TicketTelaCheia({ detalhe, url, voltar, podeRegistrar, podeEncerrar, podeResolver = false, atraso = null }: TicketTelaCheiaProps) {
  const router = useRouter();
  const { ticket, saida, motorista } = detalhe;
  const [aviso, setAviso] = useState<string | null>(null);
  // Portal no body: o `transform` que a animação de entrada deixa no conteúdo da página
  // vira o bloco de contenção do `fixed` e o ticket encolhia (passe visual 4a, D1).
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  // Retida ou cancelada não é carga liberada: nada de mandar o ticket ao motorista.
  const liberada = saida.status === "emitida";

  async function compartilhar() {
    const dados = { title: `Carga ${ticket.codigo}`, text: `Carga ${ticket.codigo} · placa ${formatarPlaca(ticket.placa)}`, url };
    try {
      if (typeof navigator.share === "function") {
        await navigator.share(dados);
        return;
      }
      await navigator.clipboard.writeText(url);
      setAviso("Link copiado.");
    } catch {
      setAviso("Não foi possível compartilhar. Copie o link: " + url);
    }
  }

  const zap = motorista
    ? linkWhatsapp(
        motorista.whatsapp,
        mensagemMotorista({ codigo: ticket.codigo, placa: formatarPlaca(ticket.placa), destino: `${ticket.rodovia} km ${formatKm(ticket.km)}`, url })
      )
    : null;

  if (!montado) return null;
  return createPortal(
    <div className="fixed inset-0 z-70 overflow-y-auto bg-paper px-4 py-5 space-y-4" data-testid="ticket-tela-cheia">
      <TicketCarga ticket={ticket} url={url} />
      <div className="max-w-sm mx-auto space-y-3">
        <RecebidoDepoisDaParada atraso={atraso} />
        {liberada && (
          <button type="button" onClick={() => void compartilhar()} className={`${BOTAO} bg-accent-700 text-paper`}>
            Compartilhar
          </button>
        )}
        {liberada && zap && (
          <a href={zap} target="_blank" rel="noopener noreferrer"
            className={`${BOTAO} flex items-center justify-center border border-subtle text-forest-ink`}>
            Enviar ao motorista ({motorista!.nome})
          </a>
        )}
        {aviso && <p role="status" className="text-app-body text-lichen break-all">{aviso}</p>}

        <ConferenciaDetalhe saida={saida} podeResolver={podeResolver} onOk={() => router.refresh()} />

        <LocalizacaoDetalhe detalhe={detalhe} />

        {(detalhe.fotoTermometroUrl || detalhe.fotoDestinoUrl || detalhe.fotoCaminhaoUrl) && (
          <section className="space-y-2" data-testid="saida-fotos">
            {/* URL pré-assinada do R2 (curta); next/image não serve para ela. */}
            {detalhe.fotoCaminhaoUrl && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={detalhe.fotoCaminhaoUrl} alt="Foto do caminhão com a estampa" className="w-full rounded-md" />
                <figcaption className="text-app-label text-lichen mt-1">Caminhão (foto com estampa)</figcaption>
              </figure>
            )}
            {detalhe.fotoTermometroUrl && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={detalhe.fotoTermometroUrl} alt="Foto da leitura do termômetro" className="w-full rounded-md" />
                <figcaption className="text-app-label text-lichen mt-1">Leitura do termômetro</figcaption>
              </figure>
            )}
            {detalhe.fotoDestinoUrl && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={detalhe.fotoDestinoUrl} alt="Foto do destino da carga retida" className="w-full rounded-md" />
                <figcaption className="text-app-label text-lichen mt-1">Destino da carga retida</figcaption>
              </figure>
            )}
          </section>
        )}

        {podeRegistrar && saida.status === "emitida" && (
          <AcaoComTexto titulo="Cancelar saída" rotulo="Motivo do cancelamento *" campo="motivo" saidaId={saida.id}
            acao={cancelarSaidaAction} onOk={() => router.refresh()} />
        )}
        {podeRegistrar && saida.status === "retida" && !saida.retencaoDestino && (
          <AcaoComTexto titulo="Informar destino: retorno à usina" rotulo="Observação *" campo="observacao" saidaId={saida.id}
            acao={destinoRetidaAction} foto onOk={() => router.refresh()} />
        )}
        {podeEncerrar && saida.status === "retida" && saida.retencaoDestino && !saida.retencaoEncerrada && (
          <AcaoComTexto titulo="Encerrar retenção" rotulo="Observação" campo="observacao" saidaId={saida.id}
            acao={encerrarRetencaoAction} opcional onOk={() => router.refresh()} />
        )}

        <Link href={voltar} className={`${BOTAO} flex items-center justify-center border border-subtle`}>
          Nova saída
        </Link>
      </div>
    </div>,
    document.body
  );
}

/**
 * Localização da emissão (4b): só aqui, para quem vê a saída (RLS). O ticket público mostra só o selo.
 * Saída anterior à 4b (localização nula) não mostra nada.
 */
function LocalizacaoDetalhe({ detalhe }: { detalhe: SaidaDetalhe }) {
  const { saida, gps, anonimizadaEm } = detalhe;
  if (saida.localizacao === null) return null;
  return (
    <section className="rounded-md border border-subtle p-3 text-app-body space-y-1" data-testid="saida-localizacao">
      <p className="font-semibold text-forest-ink">Localização na emissão</p>
      {gps ? (
        <p className="font-mono">
          {gps.lat.toFixed(6)}, {gps.lng.toFixed(6)} · ±{Math.round(gps.precisaoM)} m
          {gps.distanciaM !== null ? ` · ${formatDecimal(Math.round(gps.distanciaM), 0)} m da usina` : " · usina sem coordenada"}
        </p>
      ) : anonimizadaEm ? (
        <p>Apagada em {new Date(anonimizadaEm).toLocaleDateString("pt-BR", { timeZone: FUSO_PADRAO })} pelo prazo de guarda.</p>
      ) : (
        <p>Sem localização do celular.</p>
      )}
    </section>
  );
}

/**
 * Pendência de conferência da saída feita sem internet (DECISÃO-83): motivos para todos que veem a saída;
 * gestor/admin aceita com justificativa ou cancela. Resolvida: mostra a decisão.
 */
function ConferenciaDetalhe({ saida, podeResolver, onOk }: { saida: SaidaDetalhe["saida"]; podeResolver: boolean; onOk: () => void }) {
  if (!saida.conferenciaStatus) return null;
  // 5b: saída cancelada não recebe outra decisão (o banco também recusa).
  const pendente = saida.conferenciaStatus === "pendente" && saida.status !== "cancelada";
  const codigoRepetido = saida.conferenciaMotivos.includes("codigo_repetido");
  return (
    <>
    {codigoRepetido && (
      <p role="alert" className="rounded-md bg-status-block-bg text-status-block-text p-3 text-app-body font-semibold"
        data-testid="saida-codigo-repetido">
        Código repetido: o QR e o ticket público deste código abrem a OUTRA carga (a primeira gravada). Avise o
        apontador e use os dados desta tela.
      </p>
    )}
    <section className={`rounded-md p-3 text-app-body space-y-2 ${pendente ? "bg-status-warn-bg text-status-warn-text" : "border border-subtle"}`}
      data-testid="saida-conferencia" role={pendente ? "alert" : undefined}>
      <p className="font-semibold">{CONFERENCIA_STATUS_LABEL[saida.conferenciaStatus]} (saída feita sem internet)</p>
      <ul className="list-disc pl-5">
        {saida.conferenciaMotivos.map((m) => <li key={m}>{CONFERENCIA_MOTIVO_LABEL[m]}</li>)}
      </ul>
      {pendente && podeResolver && (
        <div className="space-y-2">
          <AcaoComTexto titulo="Aceitar (conferida)" rotulo="Justificativa *" campo="justificativa" saidaId={saida.id}
            acao={resolverConferenciaAction} extra={{ decisao: "aceitar" }} onOk={onOk} />
          {saida.status !== "retida" && (
            <AcaoComTexto titulo="Cancelar a carga" rotulo="Justificativa *" campo="justificativa" saidaId={saida.id}
              acao={resolverConferenciaAction} extra={{ decisao: "cancelar" }} onOk={onOk} />
          )}
        </div>
      )}
    </section>
    </>
  );
}

function AcaoComTexto(props: {
  titulo: string;
  rotulo: string;
  campo: string;
  saidaId: string;
  acao: (prev: SimplesState, fd: FormData) => Promise<SimplesState>;
  onOk: () => void;
  foto?: boolean;
  opcional?: boolean;
  /** Campos fixos enviados junto (ex.: a decisão da conferência). */
  extra?: Record<string, string>;
}) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const id = `${props.campo}-${props.titulo.length}`;

  async function enviar(form: HTMLFormElement) {
    setPending(true);
    setErro(null);
    try {
      const fd = new FormData(form);
      fd.set("saida_id", props.saidaId);
      for (const [k, v] of Object.entries(props.extra ?? {})) fd.set(k, v);
      const f = fd.get("foto_destino");
      if (f instanceof File && f.size > 0) fd.set("foto_destino", await reduzirFoto(f));
      const r = await props.acao(null, fd);
      if (!r?.ok) {
        setErro(r && !r.ok ? (r.error ?? "Falha.") : "Falha.");
        return;
      }
      setAberto(false);
      props.onOk();
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede. Confira a conexão e tente de novo.");
    } finally {
      setPending(false);
    }
  }

  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className={`${BOTAO} border border-subtle`}>
        {props.titulo}
      </button>
    );
  }
  return (
    <form className="space-y-2 border border-subtle rounded-md p-3" onSubmit={(e) => { e.preventDefault(); void enviar(e.currentTarget); }}>
      <p className="font-semibold">{props.titulo}</p>
      {props.foto && (
        <div>
          <label htmlFor={`${id}-foto`} className="block text-app-label font-semibold mb-1">Foto *</label>
          <input id={`${id}-foto`} name="foto_destino" type="file" accept="image/*" capture="environment" required className="min-h-[44px]" />
        </div>
      )}
      <label htmlFor={id} className="block text-app-label font-semibold">{props.rotulo}</label>
      <textarea id={id} name={props.campo} required={!props.opcional} rows={2} className={inputCls(false)} />
      {erro && <p role="alert" className="text-app-body text-status-block-text">{erro}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="px-4 min-h-[44px] bg-accent-700 text-paper rounded-md font-semibold disabled:opacity-50">
          {pending ? "Enviando…" : "Confirmar"}
        </button>
        <button type="button" onClick={() => setAberto(false)} className="px-4 min-h-[44px] rounded-md border border-subtle">
          Voltar
        </button>
      </div>
    </form>
  );
}
