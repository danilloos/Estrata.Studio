"use client";

import Link from "next/link";
import clsx from "clsx";
import type { AlertTone, HomeAlerta } from "@/lib/home/schema";

const TONE_DOT: Record<AlertTone, string> = {
  danger: "bg-status-block-dot",
  warning: "bg-status-warn-dot",
};

/**
 * Barra delgada sob o mapa (T-153) — substitui a coluna lateral de 320px que
 * comprimia o mapa na `/home`.
 *
 * Mesma informação da `AlertasSidebar` + card de tarefas, em UMA linha
 * rolável horizontalmente: o mapa passa a ocupar a largura inteira e os
 * alertas viram chips escaneáveis em vez de uma lista vertical alta.
 *
 * O botão "localizar" continua sendo o gatilho do `flyTo` no mapa (não
 * navega) — comportamento herdado da sidebar, preservado de propósito.
 */
export interface BarraInferiorProps {
  tarefasAtivas: number;
  alertas: HomeAlerta[];
  onLocalizar?: (alerta: HomeAlerta) => void;
}

export function BarraInferior({ tarefasAtivas, alertas, onLocalizar }: BarraInferiorProps) {
  return (
    <section
      data-barra-inferior
      aria-label="Tarefas e alertas"
      className="flex items-stretch gap-3 bg-paper border border-subtle rounded-card px-3 py-2.5 overflow-x-auto"
    >
      <Link
        href="/minhas-tarefas"
        data-testid="home-card-tarefas"
        className="flex min-h-11 lg:min-h-0 items-center gap-2 shrink-0 pr-3 border-r border-subtle hover:opacity-80 transition-opacity"
      >
        <span className="font-display font-medium text-[19px] text-forest-ink tnum leading-none">
          {tarefasAtivas}
        </span>
        <span className="text-app-label uppercase tracking-[0.06em] text-lichen leading-tight">
          Minhas
          <br />
          tarefas
        </span>
      </Link>

      {alertas.length === 0 ? (
        <p
          data-alertas-empty
          className="flex items-center text-app-body text-lichen px-1"
        >
          Sem alertas ativos.
        </p>
      ) : (
        <ul className="flex items-center gap-2 list-none p-0 m-0" data-alertas>
          {alertas.map((alerta) => {
            const temGeo = alerta.latitude !== null && alerta.longitude !== null;
            return (
              <li key={alerta.id} className="shrink-0">
                <span className="inline-flex items-center gap-2 rounded-input border border-data px-2.5 lg:py-1.5">
                  <span
                    aria-hidden="true"
                    className={clsx("w-1.5 h-1.5 rounded-full shrink-0", TONE_DOT[alerta.tone])}
                  />
                  <Link
                    href={alerta.href}
                    className="inline-flex min-h-11 items-center lg:min-h-0 text-app-body text-forest-ink hover:underline whitespace-nowrap"
                  >
                    {alerta.titulo}
                  </Link>
                  {temGeo && onLocalizar && (
                    <button
                      type="button"
                      onClick={() => onLocalizar(alerta)}
                      data-localizar={alerta.id}
                      aria-label={`Localizar ${alerta.titulo} no mapa`}
                      className="text-caption text-accent-700 underline whitespace-nowrap"
                    >
                      localizar
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
