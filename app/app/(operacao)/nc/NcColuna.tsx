"use client";

import type { ReactNode } from "react";
import clsx from "clsx";
import { motion } from "framer-motion";
import { useDroppable } from "@dnd-kit/core";
import { SetaIcon } from "@/components/icons/sinais";
import { useMovimento } from "@/components/shell/movimento";
import { ETAPAS_NC_ATIVAS, ETAPA_NC_LABEL, type EtapaNc } from "@/lib/tarefa/nc/status";
import { CRITERIO_AVANCO_NC, idCelula } from "@/lib/tarefa/nc/quadro";

const FATIAS = ETAPAS_NC_ATIVAS.length - 1;

/** Testemunho de sondagem que enche a cada etapa: vazio ao abrir, cheio ao encerrar. */
function Testemunho({ etapa }: { etapa: EtapaNc }) {
  const cheias = ETAPAS_NC_ATIVAS.indexOf(etapa);
  const cancelada = cheias < 0;
  return (
    <svg aria-hidden viewBox="0 0 10 22" width={10} height={22} className="shrink-0 text-forest-ink">
      {Array.from({ length: FATIAS }, (_, i) => {
        const cheia = FATIAS - i <= cheias;
        return (
          <rect
            key={i}
            x={0.75}
            y={0.75 + i * 4.2}
            width={8.5}
            height={3.2}
            stroke="currentColor"
            strokeWidth={cheia ? 1 : 0.8}
            strokeDasharray={cancelada ? "1.6 1.2" : undefined}
            strokeOpacity={cheia ? 1 : 0.55}
            fill={cheia ? "currentColor" : "none"}
          />
        );
      })}
    </svg>
  );
}

export interface NcCabecalhoProps {
  etapa: EtapaNc;
  total: number;
  vencidas: number;
  recolhida: boolean;
  onAlternar: (etapa: EtapaNc) => void;
}

/** Cabeçalho da coluna. O botão inteiro recolhe e abre. */
export function NcCabecalho({ etapa, total, vencidas, recolhida, onAlternar }: NcCabecalhoProps) {
  const nome = ETAPA_NC_LABEL[etapa];
  const criterio = CRITERIO_AVANCO_NC[etapa];
  return (
    <div className={clsx("min-w-0", recolhida ? "py-1" : "px-1.5 pb-1 pt-1")}>
      <button
        type="button"
        aria-expanded={!recolhida}
        aria-label={`${nome}: ${total} ${total === 1 ? "não conformidade" : "não conformidades"}`}
        title={recolhida ? `Abrir a coluna ${nome}` : `Recolher a coluna ${nome}`}
        onClick={() => onAlternar(etapa)}
        className={clsx(
          "flex w-full rounded-[10px] text-forest-ink hover:bg-forest-ink/5",
          recolhida ? "min-h-11 flex-col items-center gap-2.5 py-2" : "min-h-11 items-center gap-2 px-1.5 text-left"
        )}
      >
        <Testemunho etapa={etapa} />
        {recolhida ? (
          <>
            <span className="tnum text-app-body font-bold">{total}</span>
            <span className="text-app-label font-semibold [writing-mode:vertical-rl]">{nome}</span>
          </>
        ) : (
          <>
            <span className="min-w-0 text-app-body font-bold leading-tight">{nome}</span>
            <span className="tnum ml-auto text-app-body font-semibold text-lichen">{total}</span>
            <SetaIcon para="esquerda" className="shrink-0 text-lichen" />
          </>
        )}
      </button>
      {!recolhida && (
        <p className="min-h-[2.6em] px-1.5 text-app-label text-lichen">
          {vencidas > 0 && (
            <span className="mr-1 font-semibold text-status-block-text">
              {vencidas} {vencidas === 1 ? "vencida." : "vencidas."}
            </span>
          )}{" "}
          {criterio}
        </p>
      )}
    </div>
  );
}

export interface NcCelulaProps {
  etapa: EtapaNc;
  /** Raia da célula; vazio quando o quadro não está agrupado. */
  raia: string;
  /** Durante o arraste só a raia do cartão recebe: mudar de raia não mudaria nada na NC. */
  recebe: boolean;
  recolhida: boolean;
  total: number;
  filtrado: boolean;
  cabecalho?: ReactNode;
  children: ReactNode;
}

/** Balde de uma etapa: a área onde o cartão é solto. */
export function NcCelula({ etapa, raia, recebe, recolhida, total, filtrado, cabecalho, children }: NcCelulaProps) {
  const { setNodeRef, isOver } = useDroppable({ id: idCelula(etapa, raia), disabled: !recebe });
  return (
    <div
      ref={setNodeRef}
      data-testid={raia === "" ? `nc-coluna-${etapa}` : `nc-celula-${raia}-${etapa}`}
      data-count={total}
      className={clsx("nc-balde", recolhida ? "px-1 py-1.5" : "p-2", isOver && "nc-balde-alvo")}
    >
      {cabecalho}
      {!recolhida && (
        <div className="flex flex-col gap-2.5">
          {children}
          {total === 0 && raia === "" && (
            <p className="px-1.5 py-4 text-app-label text-lichen">{filtrado ? "Nenhuma com este filtro" : "Nenhuma aqui"}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Os cartões vizinhos deslizam para o lugar novo quando um sai ou entra. */
export function LugarDoCartao({ children }: { children: ReactNode }) {
  const { mola } = useMovimento();
  return (
    <motion.div layout="position" transition={mola}>
      {children}
    </motion.div>
  );
}
