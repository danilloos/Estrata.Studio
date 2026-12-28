"use client";

import clsx from "clsx";
import { BuscarIcon } from "@/components/icons/acao";
import {
  AGRUPAMENTOS_NC,
  AGRUPAMENTO_NC_LABEL,
  INDICADORES_NC,
  INDICADOR_NC_LABEL,
  isAgrupamentoNc,
  type AgrupamentoNc,
  type IndicadorNc,
} from "@/lib/tarefa/nc/quadro";

export interface NcFiltrosProps {
  contagem: Record<IndicadorNc, number>;
  /** Sem usuário conhecido o indicador "Comigo" não aparece. */
  mostrarComigo: boolean;
  indicador: IndicadorNc | null;
  onIndicador: (i: IndicadorNc | null) => void;
  texto: string;
  onTexto: (t: string) => void;
  agrupamento: AgrupamentoNc;
  onAgrupamento: (a: AgrupamentoNc) => void;
}

/** Indicadores que filtram, busca e agrupamento. O número do botão é a quantidade de cartões que ele mostra. */
export function NcFiltros({ contagem, mostrarComigo, indicador, onIndicador, texto, onTexto, agrupamento, onAgrupamento }: NcFiltrosProps) {
  return (
    <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
      <div role="group" aria-label="Mostrar só" className="flex max-w-full gap-1 overflow-x-auto">
        {INDICADORES_NC.filter((i) => mostrarComigo || i !== "comigo").map((i) => {
          const ativo = indicador === i;
          const alerta = i === "vencidas" && contagem[i] > 0;
          return (
            <button
              key={i}
              type="button"
              aria-pressed={ativo}
              onClick={() => onIndicador(ativo ? null : i)}
              className={clsx(
                "flex min-h-11 shrink-0 items-baseline gap-2 whitespace-nowrap rounded-[10px] px-3 py-2 text-app-label font-semibold",
                ativo ? "bg-forest-ink text-paper" : "text-forest-ink hover:bg-forest-ink/5"
              )}
            >
              <span className={clsx("tnum text-app-h2", alerta && !ativo && "text-status-block-text")}>{contagem[i]}</span>{" "}
              {INDICADOR_NC_LABEL[i]}
            </button>
          );
        })}
      </div>
      <div className="flex min-w-0 flex-1 flex-wrap items-end justify-end gap-3">
        <div className="relative min-w-[220px] flex-1 sm:max-w-[320px]">
          <BuscarIcon width={18} height={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lichen" />
          <input
            type="search"
            value={texto}
            onChange={(e) => onTexto(e.target.value)}
            aria-label="Buscar não conformidade"
            placeholder="Número, título ou pessoa"
            className="min-h-11 w-full rounded-input border border-input bg-paper py-2 pl-10 pr-3 text-app-body text-forest-ink"
          />
        </div>
        <label className="flex items-center gap-2 text-app-label font-semibold text-lichen">
          Agrupar
          <select
            value={agrupamento}
            onChange={(e) => isAgrupamentoNc(e.target.value) && onAgrupamento(e.target.value)}
            className="min-h-11 rounded-input border border-input bg-paper px-3 py-2 text-app-body font-normal text-forest-ink"
          >
            {AGRUPAMENTOS_NC.map((a) => (
              <option key={a} value={a}>
                {AGRUPAMENTO_NC_LABEL[a]}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
