"use client";

import clsx from "clsx";
import { useDraggable } from "@dnd-kit/core";
import { AlertaIcon } from "@/components/icons/sinais";
import { formatDate, hojeLocal } from "@/lib/domain/format";
import { TAREFA_PRIORIDADE_LABEL, type TarefaPrioridade } from "@/lib/domain/tarefa";
import type { ContagemConversaNc, NcCard } from "@/lib/tarefa/nc/queries";
import { ORIGEM_NC_LABEL } from "@/lib/tarefa/nc/status";
import { diasEmAberto, iniciais, ncEmTratamento, prazoEmPalavras, type PrazoNc } from "@/lib/tarefa/nc/quadro";

const NIVEIS: TarefaPrioridade[] = ["baixa", "media", "alta", "urgente"];

/** Barras de nível e a palavra: a prioridade não depende só da cor. */
function Prioridade({ valor }: { valor: string }) {
  const nivel = NIVEIS.indexOf(valor as TarefaPrioridade);
  if (nivel < 0) return null;
  const cor = nivel === 3 ? "text-status-block-text" : nivel === 2 ? "text-status-warn-text" : "text-lichen";
  return (
    <span className={clsx("flex shrink-0 items-center gap-1.5 text-app-label font-semibold", cor)}>
      <span aria-hidden className="flex items-end gap-0.5">
        {NIVEIS.map((n, i) => (
          <span key={n} className={clsx("w-[3px] rounded-[1px] bg-current", i > nivel && "opacity-25")} style={{ height: 5 + i * 2.5 }} />
        ))}
      </span>
      <span className="sr-only">Prioridade </span>
      {TAREFA_PRIORIDADE_LABEL[NIVEIS[nivel]]}
    </span>
  );
}

const COR_PRAZO: Record<PrazoNc["situacao"], string> = {
  vencido: "font-semibold text-status-block-text",
  perto: "font-semibold text-status-warn-text",
  folga: "text-forest-ink",
  sem_prazo: "text-lichen",
};

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Linha de tempo do cartão: há quanto tempo está aberta, ou quando terminou. */
function idade(nc: NcCard, hoje: string): string {
  if (ncEmTratamento(nc)) {
    const d = diasEmAberto(nc, hoje);
    return d === 0 ? "Aberta hoje" : `Aberta há ${plural(d, "dia", "dias")}`;
  }
  const cancelada = nc.etapa_nc === "cancelada";
  const quando = cancelada ? nc.cancelado_em : nc.encerrado_em;
  return `${cancelada ? "Cancelada" : "Encerrada"}${quando ? ` em ${formatDate(hojeLocal(new Date(quando)))}` : ""}`;
}

export interface NcCartaoProps {
  nc: NcCard;
  hoje: string;
  /** 0230: há pedido de cancelamento esperando outra pessoa conferir. */
  emConferencia: boolean;
  /** 0242: contestação ou pedido de reabertura sem resposta. */
  contestacao?: { texto: string; vencida: boolean } | null;
  conversa?: ContagemConversaNc;
}

/** O desenho do cartão, igual na coluna e enquanto é arrastado. */
export function NcCartaoConteudo({ nc, hoje, emConferencia, contestacao, conversa }: NcCartaoProps) {
  const prazo = prazoEmPalavras(nc, hoje);
  const [primeiro, ...outros] = nc.responsaveis;
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className="tnum truncate text-app-label text-lichen">{nc.numero ?? "Sem número"}</p>
        <Prioridade valor={nc.prioridade} />
      </div>
      <p className="mt-1.5 line-clamp-3 break-words text-[15px] font-semibold leading-snug text-forest-ink">{nc.titulo}</p>
      <p className="mt-1.5 truncate text-app-label text-lichen" data-testid="nc-card-obra">
        {nc.obra_nome}
      </p>
      <p className="truncate text-app-label text-lichen">{ORIGEM_NC_LABEL[nc.origem_nc]}</p>

      {emConferencia && (
        <p className="mt-3 text-app-label font-semibold text-status-warn-text" data-testid={`nc-card-conferencia-${nc.id}`}>
          <span aria-hidden className="amostra amostra-andamento mr-1.5 align-[-1px]" />
          Cancelamento em conferência
        </p>
      )}

      {contestacao && (
        <p className={clsx("mt-3 text-app-label font-semibold", contestacao.vencida ? "text-status-block-text" : "text-status-warn-text")}>
          <span aria-hidden className="amostra amostra-andamento mr-1.5 align-[-1px]" />
          {contestacao.texto}
        </p>
      )}

      {prazo && (
        <p className={clsx("mt-3 flex flex-wrap items-center gap-x-2 text-app-label", COR_PRAZO[prazo.situacao])}>
          {prazo.situacao === "vencido" && <AlertaIcon width={16} height={16} />}
          <span>{prazo.texto}</span>
          {nc.prazo && <span className="tnum font-normal text-lichen">{formatDate(nc.prazo)}</span>}
        </p>
      )}

      <div className="mt-3 flex items-center gap-2.5 border-t border-data pt-3">
        <span
          aria-hidden
          className={clsx(
            "grid h-8 w-8 shrink-0 place-items-center rounded-full text-label-xs font-bold",
            primeiro ? "bg-forest-ink text-paper" : "border-[1.5px] border-dashed border-current text-status-warn-text"
          )}
        >
          {primeiro ? iniciais(primeiro.nome) : "?"}
        </span>
        <div className="min-w-0 text-app-label">
          <p className={clsx("truncate font-semibold", primeiro ? "text-forest-ink" : "text-status-warn-text")}>
            {primeiro ? `${primeiro.nome}${outros.length > 0 ? ` e mais ${outros.length}` : ""}` : "Sem responsável"}
          </p>
          <p className="text-lichen">{idade(nc, hoje)}</p>
        </div>
      </div>
      {conversa && conversa.comentarios + conversa.anexos > 0 && (
        <p className="mt-2 flex flex-wrap gap-x-3 pl-[42px] text-app-label text-lichen">
          {conversa.comentarios > 0 && <span>{plural(conversa.comentarios, "comentário", "comentários")}</span>}
          {conversa.anexos > 0 && <span>{plural(conversa.anexos, "anexo", "anexos")}</span>}
        </p>
      )}
    </>
  );
}

/** Cartão na coluna. Quem não pode mover a NC abre o cartão, mas não o arrasta. */
export function NcCartao({ arrastavel, onAbrir, ...conteudo }: NcCartaoProps & { arrastavel: boolean; onAbrir: (id: string) => void }) {
  const { nc } = conteudo;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: nc.id,
    data: { etapa: nc.etapa_nc },
    disabled: !arrastavel,
    attributes: { roleDescription: "cartão que se move" },
  });
  return (
    <div
      ref={setNodeRef}
      {...(arrastavel ? { ...attributes, ...listeners } : {})}
      onClick={() => onAbrir(nc.id)}
      onKeyDown={(e) => {
        if (isDragging || (e.key !== "Enter" && (arrastavel || e.key !== " "))) {
          if (arrastavel) listeners?.onKeyDown?.(e);
          return;
        }
        e.preventDefault();
        onAbrir(nc.id);
      }}
      role="button"
      tabIndex={0}
      data-testid={`nc-card-${nc.id}`}
      className={clsx("nc-cartao select-none", arrastavel && "cursor-grab active:cursor-grabbing", isDragging && "opacity-35")}
    >
      <NcCartaoConteudo {...conteudo} />
    </div>
  );
}
