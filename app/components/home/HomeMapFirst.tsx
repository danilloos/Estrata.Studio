"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { AtalhosGrid } from "./AtalhosGrid";
import { BarraInferior } from "./BarraInferior";
import { KpiFaixa } from "./KpiFaixa";
import { RastreabilidadeChain } from "./RastreabilidadeChain";
import type { HomeMapFocusTarget } from "./HomeMap";
import type { HomeAlerta, HomeCadeiaEtapa, HomeKpis, HomeShortcut, HomeTrecho } from "@/lib/home/schema";
import type { MapaObraNc } from "@/lib/mapas/schema";

/**
 * `HomeMap` importa `maplibre-gl` (bundle pesado) — `next/dynamic({ssr:false})`
 * mantém isso fora do bundle inicial da rota mais visitada do app (Fase 8.4,
 * risco registrado no plano da Fase 8). KPIs/rodapé renderizam sem esperar.
 */
const HomeMap = dynamic(() => import("./HomeMap").then((m) => m.HomeMap), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 rounded-card border border-data bg-parchment animate-pulse" data-testid="home-map-loading" />
  ),
});

export interface HomeMapFirstProps {
  obraNome: string | null;
  tarefasAtivas: number;
  kpis: HomeKpis;
  cadeia: HomeCadeiaEtapa[];
  alertas: HomeAlerta[];
  trechos: HomeTrecho[];
  obraNc: MapaObraNc | null;
  /** Atalhos do rodapé já filtrados pela permissão (`atalhosDaHome`). */
  atalhos: HomeShortcut[];
  /** Campo (sem relatórios): a legenda do mapa troca "Não conformidade" por "Obra". */
  verRelatorios?: boolean;
}

export function HomeMapFirst({
  obraNome,
  tarefasAtivas,
  kpis,
  cadeia,
  alertas,
  trechos,
  obraNc,
  atalhos,
  verRelatorios = true,
}: HomeMapFirstProps) {
  const [focusTarget, setFocusTarget] = useState<HomeMapFocusTarget | null>(null);

  function handleLocalizar(alerta: HomeAlerta) {
    if (alerta.latitude === null || alerta.longitude === null) return;
    setFocusTarget({ latitude: alerta.latitude, longitude: alerta.longitude });
  }

  return (
    <div className="px-4 py-5 lg:px-8 lg:py-7 max-w-[1600px] mx-auto">
      <header className="mb-4" data-home-header>
        <h1 className="font-display font-bold text-[26px] text-forest-ink leading-tight">Visão geral</h1>
        <p className="text-[13.5px] text-lichen mt-1">
          Resumo consolidado da cadeia de rastreabilidade
          {obraNome ? ` — ${obraNome}` : ""}
        </p>
      </header>

      {/* T-153 — indicadores ACIMA do mapa (não mais sobrepostos), mapa em
          largura inteira com moldura, e o que era coluna lateral de 320px
          vira a barra delgada logo abaixo. */}
      <div className="flex flex-col gap-3 mb-6">
        <KpiFaixa
          kpis={kpis}
          extras={{
            trechosMonitorados: trechos.length,
            alertasAtivos: alertas.length,
            tarefasAtivas,
          }}
        />

        <div
          className="relative rounded-card border border-data overflow-hidden elev-lattice"
          style={{ height: 560 }}
          data-testid="home-map-first-map-area"
        >
          <HomeMap obraNc={obraNc} trechos={trechos} alertas={alertas} focusTarget={focusTarget} height={560} verRelatorios={verRelatorios} />
        </div>

        <BarraInferior
          tarefasAtivas={tarefasAtivas}
          alertas={alertas}
          onLocalizar={handleLocalizar}
        />
      </div>

      {/* Rodapé fixo: cadeia de rastreabilidade + atalhos (Fase 8, decisão do plano). */}
      <div className="flex flex-col gap-4">
        <RastreabilidadeChain steps={cadeia} />
        <AtalhosGrid items={atalhos} />
      </div>
    </div>
  );
}
