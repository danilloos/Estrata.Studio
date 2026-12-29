"use client";

import { ChipCamada } from "@/components/mapas/ChipCamada";
import { useEffect, useRef, useState } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { corNc } from "@/lib/mapas/color";
import { comGeo } from "@/lib/mapas/schema";
import { ROTULO_LIGANTE_USINA } from "@/lib/ligante_conta/status";
import { useAplicarBasemap, useBasemap, type BasemapId } from "@/lib/hooks/useBasemap";
import type {
  MapaObraNc,
  MapaPatioFresagem,
  MapaUsinaEstoque,
  MapaUsinaProducao,
} from "@/lib/mapas/schema";

/**
 * MapasConsolidado (Fase 6 do plano dos 5 módulos) — 1 mapa, 4 camadas
 * (NC/produção CAP/conta de ligante/fresagem) com toggle independente +
 * seletor de basemap MapTiler (Ruas default / Satélite). Markers DOM
 * (mesmo padrão de JazidaMapPanel/PilhaMapPanel) — cada camada guarda seu
 * próprio Map<id, Marker> pra poder esconder/mostrar sem recriar o mapa.
 *
 * NC é só 1 ponto (a obra ativa) — as outras 3 podem ter vários (1 por
 * usina/pátio). Raio do marker escala com o valor dentro da própria
 * camada (maior produção/volume = ponto maior); a conta de ligante tem
 * tamanho único, porque mostra situação e não quantidade; NC usa cor fixa
 * por faixa (conforme StatusBadge: <5% ok, 5-15% atenção, >15% bloqueado).
 */


interface MarcadorNormalizado {
  id: string;
  nome: string;
  latitude: number;
  longitude: number;
  valor: number;
  cor: string;
  label: string;
}

const CAMADA_COR = {
  nc: CHART_COLORS.blockDot,
  producao: CHART_COLORS.chartForest,
  estoque: CHART_COLORS.chartTeal,
  fresagem: CHART_COLORS.chartOlive,
} as const;
type CamadaId = keyof typeof CAMADA_COR;

const CAMADA_LABEL: Record<CamadaId, string> = {
  nc: "Não conformidade",
  producao: "Produção CAP",
  estoque: "Conta de ligante",
  fresagem: "Fresagem",
};

export { corNc };

/** Raio 8-22px, escalado por raiz quadrada do valor (evita ponto gigante quando 1 usina domina). */
export function raioPorValor(valor: number, max: number): number {
  if (max <= 0) return 10;
  const t = Math.sqrt(Math.max(valor, 0) / max);
  return Math.round(8 + t * 14);
}

function normalizarNc(obraNc: MapaObraNc | null): MarcadorNormalizado[] {
  if (!obraNc) return [];
  const comGeoLista = comGeo([obraNc]);
  return comGeoLista.map((o) => ({
    id: o.obraId,
    nome: o.nome,
    latitude: o.latitude,
    longitude: o.longitude,
    valor: o.taxaNcPct ?? 0,
    cor: corNc(o.taxaNcPct),
    label:
      o.taxaNcPct === null
        ? `${o.nome} — sem fichas avaliadas`
        : `${o.nome} — ${o.taxaNcPct.toFixed(1)}% NC`,
  }));
}

function normalizarProducao(rows: MapaUsinaProducao[]): MarcadorNormalizado[] {
  const max = Math.max(0, ...rows.map((r) => r.producaoT));
  return rows.map((r) => ({
    id: r.usinaId,
    nome: r.nome,
    latitude: r.latitude,
    longitude: r.longitude,
    valor: r.producaoT,
    cor: CAMADA_COR.producao,
    label: `${r.nome} — ${r.producaoT.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} t (mês)`,
  }));
}

export function normalizarEstoque(rows: MapaUsinaEstoque[]): MarcadorNormalizado[] {
  return comGeo(rows).map((r) => ({
    id: r.usinaId,
    nome: r.nome,
    latitude: r.latitude,
    longitude: r.longitude,
    valor: 0,
    cor: CAMADA_COR.estoque,
    label: `${r.nome}: ${ROTULO_LIGANTE_USINA[r.ligante]}`,
  }));
}

function normalizarFresagem(rows: MapaPatioFresagem[]): MarcadorNormalizado[] {
  return rows.map((r) => ({
    id: r.patioId,
    nome: r.nome,
    latitude: r.latitude,
    longitude: r.longitude,
    valor: r.volumeM3,
    cor: CAMADA_COR.fresagem,
    label: `${r.nome} — ${r.volumeM3.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m³ (mês)`,
  }));
}

export interface MapasConsolidadoProps {
  obraNc: MapaObraNc | null;
  producao: MapaUsinaProducao[];
  estoque: MapaUsinaEstoque[];
  fresagem: MapaPatioFresagem[];
  height?: number;
}

export function MapasConsolidado({
  obraNc,
  producao,
  estoque,
  fresagem,
  height = 560,
}: MapasConsolidadoProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Record<CamadaId, Map<string, maplibregl.Marker>>>({
    nc: new Map(),
    producao: new Map(),
    estoque: new Map(),
    fresagem: new Map(),
  });

  const { BASEMAPS, basemap, setBasemap } = useBasemap();
  const [camadasAtivas, setCamadasAtivas] = useState<Record<CamadaId, boolean>>({
    nc: true,
    producao: true,
    estoque: true,
    fresagem: true,
  });

  const dados: Record<CamadaId, MarcadorNormalizado[]> = {
    nc: normalizarNc(obraNc),
    producao: normalizarProducao(producao),
    estoque: normalizarEstoque(estoque),
    fresagem: normalizarFresagem(fresagem),
  };

  useEffect(() => {
    if (!containerRef.current || !BASEMAPS.ruas || mapRef.current) return;

    const todosPontos = Object.values(dados).flat();
    const center: [number, number] =
      todosPontos.length > 0
        ? [todosPontos[0].longitude, todosPontos[0].latitude]
        : [-46.6, -23.5];

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASEMAPS[basemap] ?? BASEMAPS.ruas,
      center,
      zoom: 10,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    mapRef.current = map;

    return () => {
      Object.values(markersRef.current).forEach((grupo) => {
        grupo.forEach((m) => m.remove());
        grupo.clear();
      });
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useAplicarBasemap(mapRef, BASEMAPS[basemap]);

  // Sincroniza markers de cada camada com os dados + visibilidade.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    (Object.keys(CAMADA_COR) as CamadaId[]).forEach((camada) => {
      const grupo = markersRef.current[camada];
      const itens = camadasAtivas[camada] ? dados[camada] : [];
      const max = Math.max(0, ...dados[camada].map((i) => i.valor));

      const idsAtivos = new Set(itens.map((i) => i.id));
      for (const [id, marker] of grupo.entries()) {
        if (!idsAtivos.has(id)) {
          marker.remove();
          grupo.delete(id);
        }
      }

      itens.forEach((item) => {
        if (grupo.has(item.id)) return;
        const el = document.createElement("div");
        const raio = raioPorValor(item.valor, max);
        el.style.width = `${raio}px`;
        el.style.height = `${raio}px`;
        el.style.borderRadius = "50%";
        el.style.backgroundColor = item.cor;
        el.style.border = "2px solid white";
        el.style.boxShadow = "0 1px 4px rgba(0,0,0,0.4)";
        el.title = item.label;
        el.dataset.camada = camada;
        el.dataset.markerId = item.id;

        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([item.longitude, item.latitude])
          .addTo(map);
        grupo.set(item.id, marker);
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obraNc, producao, estoque, fresagem, camadasAtivas]);

  function toggleCamada(camada: CamadaId) {
    setCamadasAtivas((prev) => ({ ...prev, [camada]: !prev[camada] }));
  }

  if (!BASEMAPS.ruas) {
    return (
      <div
        className="flex flex-col items-center justify-center bg-parchment border border-data rounded-card px-4 text-center"
        style={{ height }}
        data-testid="mapas-fallback"
      >
        <div className="text-app-body font-bold text-forest-ink mb-1">Mapa indisponível</div>
        <p className="text-app-label text-lichen max-w-xs">
          Defina <code className="font-mono">NEXT_PUBLIC_MAPTILER_KEY</code> no{" "}
          <code className="font-mono">.env.local</code> para habilitar o mapa. Chave gratuita em{" "}
          <a
            href="https://cloud.maptiler.com/account/keys/"
            target="_blank"
            rel="noreferrer"
            className="text-forest-ink underline"
          >
            maptiler.com
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" data-testid="mapas-camadas">
          {(Object.keys(CAMADA_COR) as CamadaId[]).map((camada) => (
            <ChipCamada
              key={camada}
              cor={CAMADA_COR[camada]}
              ativo={camadasAtivas[camada]}
              onClick={() => toggleCamada(camada)}
              testId={`mapas-toggle-${camada}`}
            >
              {CAMADA_LABEL[camada]} ({dados[camada].length})
            </ChipCamada>
          ))}
        </div>

        <div className="flex gap-1" data-testid="mapas-basemap" role="group" aria-label="Basemap">
          {(["ruas", "satelite"] as BasemapId[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setBasemap(id)}
              data-testid={`mapas-basemap-${id}`}
              data-ativo={basemap === id}
              className={
                basemap === id
                  ? "btn btn-fill btn-sm"
                  : "btn btn-outline btn-sm"
              }
            >
              {id === "ruas" ? "Ruas" : "Satélite"}
            </button>
          ))}
        </div>
      </div>

      <div className="relative" style={{ height }} data-testid="mapas-wrap">
        <div
          ref={containerRef}
          className="rounded-card border border-data overflow-hidden"
          style={{ position: "absolute", inset: 0 }}
          data-testid="mapas-map"
        />
      </div>
    </div>
  );
}
