"use client";

import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { ETAPA_NC_LABEL, isEtapaNc } from "@/lib/tarefa/nc/status";
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useSensor,
  useSensors,
  useDroppable,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  KANBAN_COLUNAS,
  calcularPosicao,
  isTarefaStatus,
  TAREFA_ORIGEM_LABEL,
  TAREFA_PRIORIDADE_LABEL,
  TAREFA_STATUS_LABEL,
  PRIORIDADE_TONE,
  type TarefaOrigemTipo,
  type TarefaPrioridade,
  type TarefaStatus,
} from "@/lib/domain/tarefa";
import { formatDate, hojeLocal } from "@/lib/domain/format";
import type { MembroObraOption, TarefaMinhaRow } from "@/lib/tarefa/schema";
import { planejarMovimento, agruparPorColuna } from "./kanban-logic";
import type { TarefaActionState } from "@/lib/tarefa/schema";
import { TarefaModal, type OrigemPendenciaPrefill } from "./TarefaModal";

/**
 * TarefasKanban (T-63 + rework 0043 + T-172) — 4 colunas com drag-and-drop
 * ordenável (@dnd-kit/sortable): a ordem dentro da coluna persiste em
 * `posicao`. Teclado: Espaço pega/solta, setas movem, Esc cancela, Enter
 * abre o card. Card click abre o TarefaModal (janela flutuante com
 * form + sub-tarefas + chat) — era navegação para a rota de detalhe.
 *
 * Online-only v1 (decisão da fatia): mover chama a Server Action direto;
 * sem fila offline. Otimista local: o card já aparece na coluna destino e
 * volta se a action falhar (transição inválida / permissão).
 *
 * React 18: pending via useState (sem startTransition(async) — molde T-61).
 * Tokens Studio (DS — tela atualizada no rework, migrou junto).
 */

const TONE_DOT: Record<string, string> = {
  success: "bg-status-ok-dot",
  attention: "bg-status-warn-dot",
  danger: "bg-status-block-dot",
  neutral: "bg-lichen",
};

interface KanbanCardProps {
  tarefa: TarefaMinhaRow;
  arrastando: boolean;
  onAbrir: (id: string) => void;
}

function KanbanCard({ tarefa, arrastando, onAbrir }: KanbanCardProps) {
  const podeEscrever = usePodeEscrever();
  const router = useRouter();
  // NC (T-218 f1): só leitura aqui; etapa e campos mudam em /nc.
  const etapaNc = tarefa.etapa_nc && isEtapaNc(tarefa.etapa_nc) ? tarefa.etapa_nc : null;
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: tarefa.id,
    data: { status: tarefa.status },
    disabled: !podeEscrever || etapaNc !== null,
  });
  const abrir = (id: string) => (etapaNc ? router.push(`/nc?nc=${id}`) : onAbrir(id));
  // Translate (não Transform): sobre uma coluna o dnd-kit escala o card ativo à altura dela.
  const style = { transform: CSS.Translate.toString(transform), transition };

  const prioridade = tarefa.prioridade as TarefaPrioridade;
  const origem = tarefa.origem_tipo as TarefaOrigemTipo;
  const hoje = hojeLocal();
  const atrasada =
    tarefa.status !== "concluida" &&
    tarefa.data_fim_planejada !== null &&
    tarefa.data_fim_planejada < hoje;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      // O dnd-kit marca `aria-disabled="true"` quando o ARRASTO está desligado (leitor, fiscal, tarefa de NC), mas o
      // cartão segue clicável e abre a tarefa: leitor de tela e ferramentas não podem tratá-lo como desabilitado.
      aria-disabled={undefined}
      onClick={() => abrir(tarefa.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !arrastando) {
          e.preventDefault();
          abrir(tarefa.id);
          return;
        }
        listeners?.onKeyDown?.(e);
      }}
      data-testid={`kanban-card-${tarefa.id}`}
      className={`bg-paper rounded-card p-3 elev-lattice cursor-grab active:cursor-grabbing select-none ${
        arrastando ? "opacity-40 ring-2 ring-forest-ink" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <span className="text-app-body font-semibold text-forest-ink leading-snug underline decoration-transparent hover:decoration-current">
          {tarefa.titulo}
        </span>
        <span
          aria-label={`Prioridade ${TAREFA_PRIORIDADE_LABEL[prioridade]}`}
          className={`shrink-0 w-2.5 h-2.5 rounded-full mt-1 ${
            TONE_DOT[PRIORIDADE_TONE[prioridade]]
          }`}
        />
      </div>
      <div className="flex items-center gap-2 text-app-label text-lichen">
        {etapaNc ? (
          <span data-testid="kanban-selo-nc" className="font-semibold text-forest-ink">
            {tarefa.numero ?? "NC"} · {ETAPA_NC_LABEL[etapaNc]}
          </span>
        ) : (
          <span>{TAREFA_ORIGEM_LABEL[origem] ?? origem}</span>
        )}
        {tarefa.data_fim_planejada && (
          <>
            <span aria-hidden>·</span>
            <span
              className={atrasada ? "text-status-block-text font-semibold" : ""}
            >
              {tarefa.data_inicio_planejada
                ? `${formatDate(tarefa.data_inicio_planejada)} → ${formatDate(tarefa.data_fim_planejada)}`
                : formatDate(tarefa.data_fim_planejada)}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

interface KanbanColunaProps {
  status: TarefaStatus;
  cards: TarefaMinhaRow[];
  arrastandoId: string | null;
  onAbrir: (id: string) => void;
}

function KanbanColuna({ status, cards, arrastandoId, onAbrir }: KanbanColunaProps) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div
      ref={setNodeRef}
      data-testid={`kanban-coluna-${status}`}
      data-count={cards.length}
      className={`flex-1 min-w-[240px] rounded-card bg-parchment p-3 flex flex-col gap-3 ${
        isOver ? "ring-2 ring-forest-ink/40" : ""
      }`}
    >
      <div className="flex items-center justify-between px-1">
        <span className="text-app-label font-sans font-semibold text-lichen">
          {TAREFA_STATUS_LABEL[status]}
        </span>
        <span
          className="text-app-label text-lichen bg-paper rounded-full px-2 py-0.5 border border-data"
          data-testid={`kanban-count-${status}`}
        >
          {cards.length}
        </span>
      </div>
      <div className="flex flex-col gap-2 min-h-[120px]">
        <SortableContext items={cards.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {cards.map((t) => (
            <KanbanCard key={t.id} tarefa={t} arrastando={arrastandoId === t.id} onAbrir={onAbrir} />
          ))}
        </SortableContext>
        {cards.length === 0 && (
          <p className="text-app-label text-lichen text-center py-6 border border-dashed border-data rounded-input">
            Arraste tarefas para cá
          </p>
        )}
      </div>
    </div>
  );
}

export function TarefasKanban({
  rows,
  moverAction,
  carregarDetalhe,
  membros,
  tarefaInicialId,
  abrirCriacao,
  origemPrefill,
}: {
  rows: TarefaMinhaRow[];
  moverAction: (
    tarefaId: string,
    de: string,
    para: string,
    vizinhos: { anteriorId: string | null; seguinteId: string | null }
  ) => Promise<TarefaActionState>;
  carregarDetalhe: (id: string) => Promise<
    | { ok: true; detalhe: import("@/lib/tarefa/schema").TarefaDetalhe }
    | { ok: false; error: string }
  >;
  membros: MembroObraOption[];
  /** Deep-link ?tarefa=<id> — abre o modal já na tarefa (destino de e-mail). */
  tarefaInicialId?: string | null;
  /** Deep-link ?modal=1 — abre o modal em modo criação. */
  abrirCriacao?: boolean;
  /** Prefill de delegação (?origem_tipo=...&...) — modal de criação pré-preenchido. */
  origemPrefill?: OrigemPendenciaPrefill | null;
}) {
  const podeEscrever = usePodeEscrever();
  // Otimista amarrado às rows de origem: rows novas do servidor (revalidate, filtro, criação) o descartam.
  const [otimista, setOtimista] = useState<{
    base: TarefaMinhaRow[];
    lista: TarefaMinhaRow[];
  } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [arrastandoId, setArrastandoId] = useState<string | null>(null);

  // --- modal (rework 0043) ---
  const [detalhe, setDetalhe] = useState<import("@/lib/tarefa/schema").TarefaDetalhe | null>(null);
  const [modalCriacao, setModalCriacao] = useState(Boolean(abrirCriacao || origemPrefill));
  // Deep-link ?tarefa=NÃO abre ainda — o useEffect busca o detalhe primeiro
  // e `abrirTarefa` abre o modal pronto (evita flicker de modo-criação).
  const [modalAberta, setModalAberta] = useState(
    Boolean(abrirCriacao || origemPrefill)
  );
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(false);

  // Deep-link ?tarefa=<id>: busca o detalhe no mount (o modal precisa do
  // snapshot — sem isto abre em modo criação; achado do passe visual).
  useEffect(() => {
    if (tarefaInicialId) {
      void abrirTarefa(tarefaInicialId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const efetivas = otimista?.base === rows ? otimista.lista : rows;
  const porColuna = agruparPorColuna(efetivas, KANBAN_COLUNAS);

  const sensors = useSensors(
    // Dedo: toque longo pega o cartão; deslizar rola a tela. Igual ao quadro de NC.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
    })
  );

  const tituloDe = (id: UniqueIdentifier) =>
    efetivas.find((r) => r.id === id)?.titulo ?? "sem título";
  const descreverAlvo = (id: UniqueIdentifier | undefined) => {
    const card = efetivas.find((r) => r.id === id);
    if (card) return `sobre a tarefa ${card.titulo}`;
    const status = String(id);
    return isTarefaStatus(status)
      ? `na coluna ${TAREFA_STATUS_LABEL[status]}`
      : "fora das colunas";
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      `Tarefa ${tituloDe(active.id)} pega. Use as setas para mover e Espaço para soltar.`,
    onDragOver: ({ active, over }) =>
      `Tarefa ${tituloDe(active.id)} ${descreverAlvo(over?.id)}.`,
    onDragEnd: ({ active, over }) =>
      `Tarefa ${tituloDe(active.id)} solta ${descreverAlvo(over?.id)}.`,
    onDragCancel: ({ active }) =>
      `Movimento cancelado. A tarefa ${tituloDe(active.id)} voltou ao lugar.`,
  };
  const screenReaderInstructions = {
    draggable:
      "Para mover uma tarefa, pressione Espaço para pegá-la, use as setas para escolher o lugar e Espaço de novo para soltar. Esc cancela. Enter abre a tarefa.",
  };

  async function abrirTarefa(id: string) {
    setCarregandoDetalhe(true);
    setErro(null);
    try {
      const r = await carregarDetalhe(id);
      if (r.ok) {
        setDetalhe(r.detalhe);
        setModalCriacao(false);
        setModalAberta(true);
      } else {
        setErro(r.error);
      }
    } catch {
      setErro("Falha ao carregar a tarefa.");
    } finally {
      setCarregandoDetalhe(false);
    }
  }

  function abrirNova() {
    setDetalhe(null);
    setModalCriacao(true);
    setModalAberta(true);
  }

  // React 18: handler async direto com rollback (SEM startTransition(async)
  // — armadilha T-61; o otimista local cobre a UX de pending).
  async function handleDragEnd(event: DragEndEvent) {
    setArrastandoId(null);
    const plano = planejarMovimento(efetivas, event.active.id, event.over?.id);
    if (!plano) return;

    const anterior = otimista;
    const posicaoDe = (id: string | null) =>
      efetivas.find((r) => r.id === id)?.posicao ?? null;
    let posicao: number | undefined;
    try {
      posicao = calcularPosicao(
        posicaoDe(plano.anteriorId),
        posicaoDe(plano.seguinteId)
      ).posicao;
    } catch {
      // Empate local de posições: o card fica onde está até o servidor decidir.
    }
    setOtimista({
      base: rows,
      lista: efetivas.map((r) =>
        r.id === plano.tarefaId
          ? { ...r, status: plano.para, posicao: posicao ?? r.posicao }
          : r
      ),
    });
    setErro(null);

    try {
      const result = await moverAction(plano.tarefaId, plano.de, plano.para, {
        anteriorId: plano.anteriorId,
        seguinteId: plano.seguinteId,
      });
      if (!result?.ok) {
        setOtimista(anterior);
        setErro(
          result && !result.ok && result.error
            ? result.error
            : "Não foi possível mover a tarefa."
        );
      }
    } catch (err) {
      setOtimista(anterior);
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede ao mover a tarefa.");
    }
  }

  return (
    <div data-testid="tarefas-kanban">
      {erro && (
        <p
          role="alert"
          className="text-app-label text-status-block-text mb-3 p-2 bg-status-block-bg rounded"
        >
          {erro}
        </p>
      )}

      {podeEscrever && (
      <div className="mb-3 flex justify-end">
        <button
          type="button"
          onClick={abrirNova}
          className="btn btn-fill btn-sm"
          data-testid="btn-nova-tarefa"
        >
          + Nova tarefa
        </button>
      </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        accessibility={{ announcements, screenReaderInstructions }}
        onDragStart={({ active }) => setArrastandoId(String(active.id))}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setArrastandoId(null)}
      >
        <div className="flex gap-4 items-stretch overflow-x-auto pb-2">
          {KANBAN_COLUNAS.map((col) => (
            <KanbanColuna
              key={col}
              status={col}
              cards={porColuna[col] ?? []}
              arrastandoId={arrastandoId}
              onAbrir={(id) => void abrirTarefa(id)}
            />
          ))}
        </div>
      </DndContext>

      {carregandoDetalhe && (
        <p className="mt-2 text-app-label text-lichen" data-testid="kanban-carregando">
          Carregando tarefa…
        </p>
      )}

      <TarefaModal
        open={modalAberta}
        onOpenChange={(open) => {
          setModalAberta(open);
          if (!open) {
            setDetalhe(null);
            setModalCriacao(false);
          }
        }}
        membros={membros}
        detalhe={modalCriacao ? null : detalhe}
        origem={modalCriacao ? origemPrefill : null}
        recarregarDetalhe={async () => {
          const id = detalhe?.tarefa?.id;
          if (!id) return;
          const r = await carregarDetalhe(id);
          if (r.ok) setDetalhe(r.detalhe);
        }}
      />
    </div>
  );
}
