"use client";

import type { FiltroTemporal } from "@/lib/mapas/camadas_analiticas/types";
import {
  JANELA_MAXIMA_MESES,
  JANELA_PADRAO_DIAS,
  type JanelaResolvida,
} from "@/lib/mapas/camadas_analiticas/janela";
import { hojeLocal } from "@/lib/domain/format";

/**
 * Controle do filtro temporal global do /mapas (T-155). Range único —
 * cada camada analítica aplica no seu próprio campo de data canônico
 * (decisão travada na sessão 43, ver Handoff item 50).
 *
 * T-49: o range agora vai para a URL e recorta as queries NO SERVIDOR. Duas
 * consequências visíveis, ambas deliberadas:
 *
 * 1. O antigo botão "Tudo" não existe mais. Ele prometia histórico ilimitado
 *    e era exatamente o que fazia a página buscar todo evento de todas as
 *    obras acessíveis. Virou "{JANELA_MAXIMA_MESES} meses", que é o teto real.
 * 2. Quando o range pedido pela URL excede o teto, `resolverJanela` recorta e
 *    marca `truncada` — e a tela avisa. Janela silenciosamente menor que a
 *    pedida seria a mesma classe de mentira que a auditoria flagrou.
 */

const PRESETS_DIAS = [7, 30, JANELA_PADRAO_DIAS] as const;

export interface FiltroTemporalControlProps {
  valor: FiltroTemporal;
  onChange: (filtro: FiltroTemporal) => void;
  /** Janela efetivamente consultada — traz o flag `truncada`. */
  janela?: JanelaResolvida;
}

function isoHoje(offsetDias = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDias);
  return hojeLocal(d);
}

function isoMesesAtras(meses: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() - meses);
  return hojeLocal(d);
}

export function FiltroTemporalControl({
  valor,
  onChange,
  janela,
}: FiltroTemporalControlProps) {
  return (
    <div className="space-y-1" data-testid="mapas-filtro-temporal">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-app-label text-lichen">
          De
          <input
            type="date"
            value={valor.inicio ?? ""}
            onChange={(e) => onChange({ ...valor, inicio: e.target.value || null })}
            data-testid="mapas-filtro-temporal-inicio"
            className="min-h-11 rounded-input border border-data px-2 py-1 text-base lg:min-h-0 lg:text-app-label"
          />
        </label>
        <label className="flex items-center gap-1.5 text-app-label text-lichen">
          até
          <input
            type="date"
            value={valor.fim ?? ""}
            onChange={(e) => onChange({ ...valor, fim: e.target.value || null })}
            data-testid="mapas-filtro-temporal-fim"
            className="min-h-11 rounded-input border border-data px-2 py-1 text-base lg:min-h-0 lg:text-app-label"
          />
        </label>
        <div className="flex gap-1">
          {PRESETS_DIAS.map((dias) => (
            <button
              key={dias}
              type="button"
              onClick={() => onChange({ inicio: isoHoje(-dias), fim: isoHoje() })}
              data-testid={`mapas-filtro-temporal-preset-${dias}`}
              className="btn btn-outline btn-sm"
            >
              {dias} dias
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              onChange({ inicio: isoMesesAtras(JANELA_MAXIMA_MESES), fim: isoHoje() })
            }
            data-testid="mapas-filtro-temporal-maximo"
            className="btn btn-outline btn-sm"
          >
            {JANELA_MAXIMA_MESES} meses
          </button>
        </div>
      </div>

      {janela?.truncada && (
        <p className="text-app-label text-lichen" data-testid="mapas-filtro-temporal-truncada">
          Período recortado no máximo de {JANELA_MAXIMA_MESES} meses — exibindo de{" "}
          {janela.inicio} a {janela.fim}.
        </p>
      )}
    </div>
  );
}
