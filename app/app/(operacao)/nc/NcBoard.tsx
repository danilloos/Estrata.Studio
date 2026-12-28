"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  KeyboardSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { formatDate, hojeLocal } from "@/lib/domain/format";
import type { NcCard, VoltaNc } from "@/lib/tarefa/nc/queries";
import type { OcorrenciasResultado } from "@/lib/tarefa/nc/ocorrencias";
import {
  ETAPAS_NC_ATIVAS,
  ETAPA_NC_LABEL,
  ORIGEM_NC_LABEL,
  isEtapaNc,
  validarMovimentoNc,
  type EtapaNc,
} from "@/lib/tarefa/nc/status";
import { ENCERRAR_COM_PEDIDO_NC, type PedidoCancelamentoNc } from "@/lib/tarefa/nc/cancelamento";
import { fraseEncerrarComRepeticao, repeticaoEmAberto, type RepeticaoNc } from "@/lib/ficha/repeticao";
import { NcPanel, type NcCampos } from "./NcPanel";
import type { NcCancelamentoProps } from "./NcCancelamento";
import type { NcActionState } from "./actions";

/**
 * Quadro de NC (T-218 f1): 6 colunas fixas + "Cancelada" sob filtro (D27).
 * Arrastar muda a etapa; se a etapa pede um campo que falta, abre o painel no
 * campo (D31). No celular a rolagem lateral e os botões do painel bastam; o
 * arraste só começa com toque longo, para não brigar com a rolagem (P10).
 *
 * Não reaproveita `TarefasKanban`: aquele ordena por `posicao` dentro de
 * colunas de `status`; aqui a coluna é `etapa_nc` e a ordem é por abertura.
 */

type Campos = NcCampos;

const PRIORIDADE_DOT: Record<string, string> = {
  baixa: "bg-lichen",
  media: "bg-status-warn-dot",
  alta: "bg-status-warn-dot",
  urgente: "bg-status-block-dot",
};

function NcCardView({
  nc,
  arrastavel,
  emConferencia,
  onAbrir,
}: {
  nc: NcCard;
  arrastavel: boolean;
  /** 0230: há pedido de cancelamento esperando outra pessoa conferir. */
  emConferencia: boolean;
  onAbrir: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: nc.id,
    data: { etapa: nc.etapa_nc },
    disabled: !arrastavel,
  });
  const hoje = hojeLocal();
  const final = nc.etapa_nc === "encerrada" || nc.etapa_nc === "cancelada";
  const atrasada = !final && nc.prazo !== null && nc.prazo < hoje;
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      onClick={() => onAbrir(nc.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !isDragging) {
          e.preventDefault();
          onAbrir(nc.id);
          return;
        }
        listeners?.onKeyDown?.(e);
      }}
      role="button"
      tabIndex={0}
      data-testid={`nc-card-${nc.id}`}
      className={`bg-paper rounded-card p-3 elev-lattice select-none ${arrastavel ? "cursor-grab active:cursor-grabbing" : ""} ${
        isDragging ? "opacity-40 ring-2 ring-forest-ink" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-1">
        <span className="text-app-label font-semibold text-lichen">{nc.numero ?? "sem número"}</span>
        <span
          aria-label={`Prioridade ${nc.prioridade}`}
          className={`shrink-0 w-2.5 h-2.5 rounded-full mt-1 ${PRIORIDADE_DOT[nc.prioridade] ?? "bg-lichen"}`}
        />
      </div>
      <p className="text-app-body font-semibold text-forest-ink leading-snug mb-2">{nc.titulo}</p>
      {emConferencia && (
        <p
          className="mb-2 text-app-label font-semibold text-status-warn-text"
          data-testid={`nc-card-conferencia-${nc.id}`}
        >
          <span aria-hidden className="amostra amostra-andamento mr-1.5 align-[-1px]" />
          Cancelamento em conferência
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-2 text-app-label text-lichen">
        <span>{ORIGEM_NC_LABEL[nc.origem_nc]}</span>
        {nc.prazo && (
          <>
            <span aria-hidden>·</span>
            <span className={atrasada ? "text-status-block-text font-semibold" : ""}>{formatDate(nc.prazo)}</span>
          </>
        )}
      </div>
      {nc.responsaveis.length > 0 && (
        <p className="mt-1 text-app-label text-lichen truncate">{nc.responsaveis.map((r) => r.nome).join(", ")}</p>
      )}
      <p className="mt-1 text-app-label text-lichen" data-testid="nc-card-obra">{nc.obra_nome}</p>
    </div>
  );
}

function Coluna({
  etapa,
  cards,
  arrastavel,
  emConferencia,
  onAbrir,
}: {
  etapa: EtapaNc;
  cards: NcCard[];
  arrastavel: boolean;
  emConferencia: ReadonlySet<string>;
  onAbrir: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: etapa });
  return (
    <div
      ref={setNodeRef}
      data-testid={`nc-coluna-${etapa}`}
      data-count={cards.length}
      className={`flex-1 min-w-[260px] rounded-card bg-parchment p-3 flex flex-col gap-3 ${isOver ? "ring-2 ring-forest-ink/40" : ""}`}
    >
      <div className="flex items-center justify-between px-1">
        <span className="text-app-label font-sans font-semibold text-lichen">{ETAPA_NC_LABEL[etapa]}</span>
        <span className="text-app-label text-lichen bg-paper rounded-full px-2 py-0.5 border border-data">{cards.length}</span>
      </div>
      <div className="flex flex-col gap-2 min-h-[120px]">
        {cards.map((c) => (
          <NcCardView key={c.id} nc={c} arrastavel={arrastavel && c.etapa_nc !== "encerrada" && c.etapa_nc !== "cancelada"} emConferencia={emConferencia.has(c.id)} onAbrir={onAbrir} />
        ))}
        {cards.length === 0 && (
          <p className="text-app-label text-lichen text-center py-6 border border-dashed border-data rounded-input">Nenhuma NC</p>
        )}
      </div>
    </div>
  );
}

export interface NcBoardProps {
  ncs: NcCard[];
  mostrarCanceladas: boolean;
  /** Obras onde o usuário é gestor/admin (encerrar e cancelar). */
  obrasGestor: string[];
  /** NCs que o usuário pode mover (`podeMoverNc`, calculado no servidor). */
  idsMovivel: string[];
  ncInicialId: string | null;
  mover: (tarefaId: string, de: EtapaNc, para: EtapaNc, campos: Campos) => Promise<NcActionState>;
  salvar: (tarefaId: string, campos: Campos) => Promise<NcActionState>;
  /** Ocorrências da NC no painel (DECISÃO-82). */
  ocorrencias?: (tarefaId: string) => Promise<OcorrenciasResultado>;
  /** 0230: voltas de etapa por NC, com o motivo de cada uma. */
  voltas?: Record<string, VoltaNc[]>;
  /** 0241: ensaios repetidos por NC, e a ação que abre a ficha nova. */
  repeticoes?: Record<string, RepeticaoNc[]>;
  repetir?: (tarefaId: string) => Promise<NcActionState>;
  /** 0230: cancelamento com segunda pessoa e troca de responsável. Sem isto o quadro funciona como antes, sem cancelar. */
  cancelamento?: {
    userId: string;
    /** Por NC: pedido esperando e último recusado. */
    pedidos: Record<string, { pendente: PedidoCancelamentoNc | null; ultimaRecusa: PedidoCancelamentoNc | null }>;
    /** Por NC com pedido esperando: quantas pessoas, além de quem pediu, podem conferir (`null` = não se sabe). */
    outrosDecisores: Record<string, number | null>;
    /** Por obra: membros a quem a NC pode ser passada. */
    membrosPorObra: Record<string, { user_id: string; nome: string }[]>;
    pedir: NcCancelamentoAcoes["pedir"];
    decidir: NcCancelamentoAcoes["decidir"];
    retirar: NcCancelamentoAcoes["retirar"];
    transferir: (tarefaId: string, novoUserId: string) => Promise<NcActionState>;
  };
}

type NcCancelamentoAcoes = Pick<NcCancelamentoProps, "pedir" | "decidir" | "retirar">;

export function NcBoard({ ncs, mostrarCanceladas, obrasGestor, idsMovivel, ncInicialId, mover, salvar, ocorrencias, voltas, repeticoes, repetir, cancelamento }: NcBoardProps) {
  const router = useRouter();
  const podeEscrever = usePodeEscrever();
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<{ id: string; alvo: EtapaNc | null; foco: string | null } | null>(
    ncInicialId ? { id: ncInicialId, alvo: null, foco: null } : null
  );

  const colunas: EtapaNc[] = mostrarCanceladas ? [...ETAPAS_NC_ATIVAS, "cancelada"] : [...ETAPAS_NC_ATIVAS];
  const porEtapa = (e: EtapaNc) => ncs.filter((n) => n.etapa_nc === e);
  const movivel = new Set(idsMovivel);
  const emConferencia = new Set(
    Object.entries(cancelamento?.pedidos ?? {})
      .filter(([, p]) => p.pendente !== null)
      .map(([id]) => id)
  );

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor)
  );

  async function aoSoltar(ev: DragEndEvent) {
    const nc = ncs.find((n) => n.id === ev.active.id);
    const para = ev.over ? String(ev.over.id) : null;
    if (!nc || !para || !isEtapaNc(para) || para === nc.etapa_nc) return;
    setErro(null);
    if (para === "encerrada" && emConferencia.has(nc.id)) {
      setErro(ENCERRAR_COM_PEDIDO_NC);
      return;
    }
    const semResultado = para === "encerrada" ? repeticaoEmAberto(repeticoes?.[nc.id] ?? []) : null;
    if (semResultado) {
      setErro(fraseEncerrarComRepeticao(semResultado));
      return;
    }

    const v = validarMovimentoNc(nc.etapa_nc, para, nc);
    if (!v.ok) {
      if (v.campo === "etapa") {
        setErro(v.error);
      } else {
        setAberta({ id: nc.id, alvo: para, foco: v.campo });
      }
      return;
    }
    try {
      const r = await mover(nc.id, nc.etapa_nc, para, {
        disposicao: nc.disposicao,
        disposicao_justificativa: nc.disposicao_justificativa,
        causa_raiz: nc.causa_raiz,
        acao_corretiva: nc.acao_corretiva,
        evidencia_eficacia: nc.evidencia_eficacia,
        motivo_cancelamento: nc.motivo_cancelamento,
      });
      if (!r?.ok) setErro(r?.error ?? "Não foi possível mover a NC.");
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede ao mover a NC.");
    }
    router.refresh();
  }

  const abertaNc = aberta ? ncs.find((n) => n.id === aberta.id) ?? null : null;
  const fechar = () => {
    setAberta(null);
    router.refresh();
  };

  return (
    <div data-testid="nc-board">
      {erro && (
        <p role="alert" data-testid="nc-erro" className="text-app-label text-status-block-text mb-3 p-2 bg-status-block-bg rounded">
          {erro}
        </p>
      )}
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={(e) => void aoSoltar(e)}>
        <div className="flex gap-4 items-stretch overflow-x-auto pb-2">
          {colunas.map((e) => (
            <Coluna
              key={e}
              etapa={e}
              cards={porEtapa(e)}
              arrastavel={podeEscrever && true}
              emConferencia={emConferencia}
              onAbrir={(id) => setAberta({ id, alvo: null, foco: null })}
            />
          ))}
        </div>
      </DndContext>

      {abertaNc && (
        <NcPanel
          key={`${abertaNc.id}-${abertaNc.etapa_nc}-${aberta?.alvo ?? ""}`}
          nc={abertaNc}
          alvoInicial={aberta?.alvo ?? null}
          focoInicial={aberta?.foco ?? null}
          podeMover={podeEscrever && movivel.has(abertaNc.id)}
          podeGerir={podeEscrever && obrasGestor.includes(abertaNc.obra_id)}
          onFechar={fechar}
          mover={mover}
          salvar={salvar}
          carregarOcorrencias={ocorrencias}
          voltas={voltas?.[abertaNc.id]}
          repeticoes={repeticoes?.[abertaNc.id]}
          repetir={repetir}
          onAtualizar={() => router.refresh()}
          cancelamento={
            cancelamento
              ? {
                  userId: cancelamento.userId,
                  pedido: cancelamento.pedidos[abertaNc.id]?.pendente ?? null,
                  ultimaRecusa: cancelamento.pedidos[abertaNc.id]?.ultimaRecusa ?? null,
                  outrosDecisores: cancelamento.outrosDecisores[abertaNc.id] ?? null,
                  candidatasDuplicada: ncs
                    .filter((n) => n.obra_id === abertaNc.obra_id && n.id !== abertaNc.id && n.etapa_nc !== "cancelada")
                    .map((n) => ({ id: n.id, numero: n.numero, titulo: n.titulo })),
                  pedir: cancelamento.pedir,
                  decidir: cancelamento.decidir,
                  retirar: cancelamento.retirar,
                }
              : undefined
          }
          transferir={
            cancelamento
              ? { membros: cancelamento.membrosPorObra[abertaNc.obra_id] ?? [], acao: cancelamento.transferir }
              : undefined
          }
        />
      )}
    </div>
  );
}
