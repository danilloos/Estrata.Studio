"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import type * as GeoJSON from "geojson";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { maptilerStyleUrl } from "@/lib/maptiler";
import { TIPOS_SONDAGEM } from "@/lib/domain/sondagem/nbr6484";
import { COR_TIPO } from "@/components/sondagem/cores";
import { CartaoFuro } from "@/components/sondagem/CartaoFuro";
import { BalaoFixo } from "@/components/ui/BalaoFixo";
import { TIPO_ROTULO } from "@/lib/sondagem/status";
import type { SondagemListRow } from "@/lib/sondagem/schema";
import type { PontoColetaMapa } from "@/lib/jazida/schema";
import type { LinhasDaMalha } from "./malha";

/**
 * SondagensMapa — SPECS §Sondagens §7: furos por tipo + poços de jazida
 * somente-leitura (D6) + eixo da malha (linha por baixo de tudo). Mesmo motor WebGL do `MapaCamadas` (1 GeoJSONSource
 * + `circle` por camada), porque o acervo cresce para centenas de furos.
 *
 * Shift+clique num furo alterna a seleção para o perfil longitudinal. Hover
 * mostra o balão do furo (`BalaoFixo` + `CartaoFuro`, T-281); clique o fixa
 * (no toque, o primeiro toque); clique no mapa vazio, "Fechar" ou Escape o
 * limpa. A seleção também é feita pela lista ao lado — o mapa não é operável
 * por teclado, a lista é (e o foco numa linha mostra o balão: `destaqueId`).
 */

const SRC_FUROS = "sondagens-src";
const SRC_POCOS = "jazidas-pontos-src";
const SRC_MALHA = "malha-eixo-src";
const LAYER_MALHA = "malha_eixo";
const LAYER_FUROS = "sondagens";
const LAYER_SELECAO = "sondagens-selecao";
const LAYER_POCOS = "jazidas_pontos";

function furosGeoJson(rows: readonly SondagemListRow[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: rows
      .filter((r) => Number.isFinite(r.longitude) && Number.isFinite(r.latitude))
      .map((r) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [r.longitude as number, r.latitude as number] },
        properties: { id: r.id, codigo: r.codigo, tipo: r.tipo, km: r.km, rodovia: r.rodovia, cor: COR_TIPO[r.tipo] },
      })),
  };
}

function pocosGeoJson(pontos: readonly PontoColetaMapa[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: pontos.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
      properties: { codigo: p.codigo, jazida_id: p.jazida_id },
    })),
  };
}

/** Popup de poço como DOM (texto do usuário nunca vira HTML — T-177). */
function popupPoco(p: { codigo: string; jazida_id: string }): HTMLElement {
  const el = document.createElement("div");
  el.className = "space-y-1";
  const titulo = document.createElement("div");
  titulo.className = "font-mono font-semibold text-sm text-forest-ink";
  titulo.textContent = p.codigo;
  const link = document.createElement("a");
  link.href = `/jazidas/${encodeURIComponent(p.jazida_id)}`;
  link.className = "block text-app-label font-semibold text-forest-ink underline";
  link.textContent = "Poço de jazida — abrir a jazida";
  el.append(titulo, link);
  return el;
}

export interface SondagensMapaProps {
  sondagens: SondagemListRow[];
  pontos: PontoColetaMapa[];
  /** Eixo da malha; ausente ou vazio = mapa só com os pontos. */
  malha?: LinhasDaMalha;
  selecionados: ReadonlySet<string>;
  onAlternar: (id: string) => void;
  /** Furo com foco na lista: mostra o balão sem fixar. */
  destaqueId?: string | null;
  height?: number;
}

const SEM_MALHA: LinhasDaMalha = { type: "FeatureCollection", features: [] };

export function SondagensMapa({ sondagens, pontos, malha = SEM_MALHA, selecionados, onAlternar, destaqueId = null, height = 520 }: SondagensMapaProps) {
  const STYLE_URL = useMemo(() => maptilerStyleUrl("streets-v2"), []);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [fixadoId, setFixadoId] = useState<string | null>(null);
  // Refs: os handlers do mapa nascem uma vez e leem sempre o valor atual.
  const dadosRef = useRef({ sondagens, pontos, malha, selecionados, onAlternar });
  useEffect(() => {
    dadosRef.current = { sondagens, pontos, malha, selecionados, onAlternar };
  });

  useEffect(() => {
    if (!containerRef.current || !STYLE_URL || mapRef.current) return;
    const furos = furosGeoJson(dadosRef.current.sondagens);
    const map = new maplibregl.Map({ container: containerRef.current, style: STYLE_URL, center: [-41.5, -12.5], zoom: 5 });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    mapRef.current = map;
    const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true, offset: 10 });

    function adicionarCamadas() {
      const d = dadosRef.current;
      // Eixo primeiro: as camadas seguintes (poços, furos, seleção) ficam por cima.
      if (!map.getSource(SRC_MALHA)) map.addSource(SRC_MALHA, { type: "geojson", data: d.malha });
      if (!map.getLayer(LAYER_MALHA)) {
        map.addLayer({
          id: LAYER_MALHA,
          type: "line",
          source: SRC_MALHA,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": CHART_COLORS.lichen, "line-width": 2.5, "line-opacity": 0.8 },
        });
      }
      if (!map.getSource(SRC_POCOS)) map.addSource(SRC_POCOS, { type: "geojson", data: pocosGeoJson(d.pontos) });
      if (!map.getSource(SRC_FUROS)) map.addSource(SRC_FUROS, { type: "geojson", data: furosGeoJson(d.sondagens) });
      // Poço de jazida embaixo e vazado: referência, não dado do acervo (D6).
      if (!map.getLayer(LAYER_POCOS)) {
        map.addLayer({
          id: LAYER_POCOS,
          type: "circle",
          source: SRC_POCOS,
          paint: {
            "circle-radius": 4,
            "circle-color": CHART_COLORS.parchment,
            "circle-stroke-color": CHART_COLORS.lichen,
            "circle-stroke-width": 1.5,
          },
        });
      }
      if (!map.getLayer(LAYER_FUROS)) {
        map.addLayer({
          id: LAYER_FUROS,
          type: "circle",
          source: SRC_FUROS,
          paint: {
            "circle-radius": 6,
            "circle-color": ["get", "cor"],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 1.5,
          },
        });
      }
      if (!map.getLayer(LAYER_SELECAO)) {
        map.addLayer({
          id: LAYER_SELECAO,
          type: "circle",
          source: SRC_FUROS,
          filter: ["in", ["get", "id"], ["literal", Array.from(d.selecionados)]],
          paint: {
            "circle-radius": 10,
            "circle-opacity": 0,
            "circle-stroke-color": CHART_COLORS.forestInk,
            "circle-stroke-width": 2.5,
          },
        });
      }
    }

    map.on("load", () => {
      adicionarCamadas();
      if (furos.features.length > 0) {
        const limites = new maplibregl.LngLatBounds();
        for (const f of furos.features) limites.extend((f.geometry as GeoJSON.Point).coordinates as [number, number]);
        map.fitBounds(limites, { padding: 48, maxZoom: 14, duration: 0 });
      }
    });
    map.on("styledata", () => {
      if (map.isStyleLoaded()) adicionarCamadas();
    });

    for (const layer of [LAYER_FUROS, LAYER_POCOS]) {
      map.on("mouseenter", layer, (e) => {
        map.getCanvas().style.cursor = "pointer";
        if (layer === LAYER_FUROS) setHoverId((e.features?.[0]?.properties as { id?: string } | undefined)?.id ?? null);
      });
      map.on("mouseleave", layer, () => {
        map.getCanvas().style.cursor = "";
        if (layer === LAYER_FUROS) setHoverId(null);
      });
    }
    map.on("click", LAYER_FUROS, (e) => {
      const f = e.features?.[0];
      if (!f || f.geometry.type !== "Point") return;
      const { id } = f.properties as { id: string };
      if (e.originalEvent.shiftKey) {
        dadosRef.current.onAlternar(id);
        return;
      }
      popup.remove();
      setFixadoId(id);
    });
    // Mapa vazio: limpa o balão fixado (clique em furo é tratado acima).
    map.on("click", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: [LAYER_FUROS] }).length === 0) setFixadoId(null);
    });
    map.on("click", LAYER_POCOS, (e) => {
      const f = e.features?.[0];
      // Furo por cima de poço: o handler do furo já respondeu.
      if (!f || f.geometry.type !== "Point" || map.queryRenderedFeatures(e.point, { layers: [LAYER_FUROS] }).length > 0) return;
      const p = f.properties as { codigo: string; jazida_id: string };
      popup.setLngLat(f.geometry.coordinates as [number, number]).setDOMContent(popupPoco(p)).addTo(map);
    });

    return () => {
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
  }, [STYLE_URL]);

  // Dados novos (filtro aplicado) → só troca o GeoJSON, sem recriar o mapa.
  useEffect(() => {
    const src = mapRef.current?.getSource(SRC_FUROS);
    if (src instanceof maplibregl.GeoJSONSource) src.setData(furosGeoJson(sondagens));
  }, [sondagens]);
  useEffect(() => {
    const src = mapRef.current?.getSource(SRC_MALHA);
    if (src instanceof maplibregl.GeoJSONSource) src.setData(malha);
  }, [malha]);
  useEffect(() => {
    const src = mapRef.current?.getSource(SRC_POCOS);
    if (src instanceof maplibregl.GeoJSONSource) src.setData(pocosGeoJson(pontos));
  }, [pontos]);
  useEffect(() => {
    const map = mapRef.current;
    if (map?.getLayer(LAYER_SELECAO)) {
      map.setFilter(LAYER_SELECAO, ["in", ["get", "id"], ["literal", Array.from(selecionados)]]);
    }
  }, [selecionados]);

  // Furo que saiu do filtro não mantém o balão.
  const existe = (id: string | null) => (id !== null && sondagens.some((s) => s.id === id) ? id : null);
  const exibidoId = existe(fixadoId) ?? existe(hoverId) ?? existe(destaqueId);
  const exibido = exibidoId ? sondagens.find((s) => s.id === exibidoId) ?? null : null;

  if (!STYLE_URL) {
    return (
      <div
        className="flex items-center justify-center bg-parchment border border-data rounded-card text-app-body text-lichen"
        style={{ height }}
        data-testid="sondagens-mapa-fallback"
      >
        Mapa indisponível — configure NEXT_PUBLIC_MAPTILER_KEY.
      </div>
    );
  }

  return (
    <div className="relative" style={{ height }} data-testid="sondagens-mapa-wrap" onMouseLeave={() => setHoverId(null)}>
      {/* position inline, não via classe: o CSS do maplibregl carrega depois
          do Tailwind e colapsaria o container (T-152). */}
      <div
        ref={containerRef}
        className="rounded-card border border-data overflow-hidden"
        style={{ position: "absolute", inset: 0 }}
        data-testid="sondagens-mapa"
      />
      <div className="absolute bottom-2 left-2 z-10 bg-paper/95 rounded-input border border-data px-2.5 py-2 flex flex-col gap-1">
        {TIPOS_SONDAGEM.map((t) => (
          <div key={t} className="flex items-center gap-1.5 text-app-label text-lichen">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COR_TIPO[t] }} />
            {TIPO_ROTULO[t]}
          </div>
        ))}
        <div className="flex items-center gap-1.5 text-app-label text-lichen">
          <span className="w-2.5 h-2.5 rounded-full shrink-0 border-[1.5px] border-lichen bg-parchment" />
          Poço de jazida (só leitura)
        </div>
        {malha.features.length > 0 ? (
          <div className="flex items-center gap-1.5 text-app-label text-lichen">
            <span className="w-3 h-0.5 rounded-full shrink-0 bg-lichen" />
            Eixo da malha
          </div>
        ) : (
          <div className="text-app-label text-stone">Sem malha cadastrada</div>
        )}
      </div>
      {exibido && (
        <BalaoFixo rotulo="Furo de sondagem" onFechar={() => { setFixadoId(null); setHoverId(null); }}>
          <CartaoFuro
            id={exibido.id}
            fixado={fixadoId === exibido.id}
            onFechar={() => setFixadoId(null)}
            previa={{ codigo: exibido.codigo, tipo: exibido.tipo }}
            rodape="Shift+clique seleciona para o perfil."
          />
        </BalaoFixo>
      )}
    </div>
  );
}
