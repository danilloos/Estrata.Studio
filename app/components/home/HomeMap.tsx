"use client";

import { useEffect, useRef, useState } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { corNc } from "@/lib/mapas/color";
import { SEGMENTO_TIPO_PISTA_LABEL } from "@/lib/segmento/schema";
import { textoPopupNc, type HomeAlerta, type HomeSegmentoResumo, type HomeTrecho } from "@/lib/home/schema";
import type { MapaObraNc } from "@/lib/mapas/schema";
import { useAplicarBasemap, useBasemap, type BasemapId } from "@/lib/hooks/useBasemap";
import { ChipCamada } from "@/components/mapas/ChipCamada";

/**
 * HomeMap (Fase 8.2, 2026-08-26) — mapa central da `/home` map-first.
 *
 * Espelha `MapasConsolidado.tsx` (Fase 6): markers DOM, fallback sem
 * `NEXT_PUBLIC_MAPTILER_KEY`, basemap ruas/satélite. **Novidade** (1º uso no
 * projeto): `maplibregl.Popup` no click de marker — trecho abre popup com a
 * lista de segmentos filhos (Fase 7), alerta abre popup com motivo + link.
 *
 * Camadas default ativas: NC + trechos + alertas georreferenciados (decisão
 * do plano da Fase 8). `segmento` não tem geometria própria — não vira
 * marker isolado, só aparece dentro do popup do `trecho` pai.
 */


type CamadaId = "nc" | "trechos" | "alertas";

const CAMADA_COR: Record<CamadaId, string> = {
  nc: CHART_COLORS.blockDot,
  trechos: CHART_COLORS.chartTeal,
  alertas: CHART_COLORS.warnDot,
};

const CAMADA_LABEL: Record<CamadaId, string> = {
  nc: "Não conformidade",
  trechos: "Trechos",
  alertas: "Alertas",
};

/** Campo (sem relatórios): a camada que marca a obra não fala em "não conformidade". */
export function rotuloCamada(camada: CamadaId, verRelatorios: boolean): string {
  return camada === "nc" && !verRelatorios ? "Obra" : CAMADA_LABEL[camada];
}

export function corAlerta(tone: HomeAlerta["tone"]): string {
  return tone === "danger" ? CHART_COLORS.blockDot : CHART_COLORS.warnDot;
}

/** Alvo de coordenada pro `map.flyTo` — vem do botão "Localizar no mapa" da `AlertasSidebar` (Fase 8.3). */
export interface HomeMapFocusTarget {
  latitude: number;
  longitude: number;
}

export interface HomeMapProps {
  obraNc: MapaObraNc | null;
  trechos: HomeTrecho[];
  alertas: HomeAlerta[];
  /**
   * Prop controlada (não `ref`) de propósito — `HomeMap` é carregado via
   * `next/dynamic({ssr:false})` na Home, e encaminhar `ref` através do
   * wrapper do `next/dynamic` é uma armadilha conhecida (não garante
   * forwarding). Uma nova referência de objeto dispara o `flyTo` mesmo
   * clicando 2x no mesmo alerta.
   */
  focusTarget?: HomeMapFocusTarget | null;
  height?: number;
  /** Quem não vê relatórios (fiscal da usina, apontador) lê "Obra" na legenda; padrão: vê. */
  verRelatorios?: boolean;
}

export function HomeMap({ obraNc, trechos, alertas, focusTarget, height = 520, verRelatorios = true }: HomeMapProps) {
  // T-149: resolvido na chamada (não em escopo de módulo) — window.__MAPTILER_KEY__
  // (prod, injetado por app/layout.tsx) ou process.env (dev/test/SSR).
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Record<CamadaId, Map<string, maplibregl.Marker>>>({
    nc: new Map(),
    trechos: new Map(),
    alertas: new Map(),
  });
  const popupRef = useRef<maplibregl.Popup | null>(null);

  const { BASEMAPS, basemap, setBasemap } = useBasemap();
  const [camadasAtivas, setCamadasAtivas] = useState<Record<CamadaId, boolean>>({
    nc: true,
    trechos: true,
    alertas: true,
  });

  const alertasComGeo = alertas.filter(
    (a): a is HomeAlerta & { latitude: number; longitude: number } =>
      typeof a.latitude === "number" && typeof a.longitude === "number"
  );

  useEffect(() => {
    if (!focusTarget || !mapRef.current) return;
    mapRef.current.flyTo({ center: [focusTarget.longitude, focusTarget.latitude], zoom: 14 });
  }, [focusTarget]);

  useEffect(() => {
    if (!containerRef.current || !BASEMAPS.ruas || mapRef.current) return;

    const primeiroPonto =
      (obraNc?.latitude != null && obraNc?.longitude != null
        ? { latitude: obraNc.latitude, longitude: obraNc.longitude }
        : trechos[0]) ?? alertasComGeo[0];
    const center: [number, number] = primeiroPonto
      ? [primeiroPonto.longitude, primeiroPonto.latitude]
      : [-46.6, -23.5];

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASEMAPS[basemap] ?? BASEMAPS.ruas,
      center,
      zoom: 10,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    // Criado antes de a caixa ter largura, o mapa nasce com 400 px, e o maplibre ignora o primeiro aviso de tamanho.
    map.once("load", () => map.resize());
    mapRef.current = map;
    popupRef.current = new maplibregl.Popup({ closeOnClick: true, maxWidth: "280px" });

    return () => {
      Object.values(markersRef.current).forEach((grupo) => {
        grupo.forEach((m) => m.remove());
        grupo.clear();
      });
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useAplicarBasemap(mapRef, BASEMAPS[basemap]);

  useEffect(() => {
    const map = mapRef.current;
    const popup = popupRef.current;
    if (!map || !popup) return;

    // Camada NC — 1 marker (obra ativa).
    syncCamada({
      map,
      popup,
      grupo: markersRef.current.nc,
      ativo: camadasAtivas.nc,
      itens:
        obraNc?.latitude != null && obraNc?.longitude != null
          ? [
              {
                id: obraNc.obraId,
                latitude: obraNc.latitude,
                longitude: obraNc.longitude,
                cor: corNc(obraNc.taxaNcPct),
                buildPopup: () => buildNcPopup(obraNc),
              },
            ]
          : [],
    });

    // Camada Trechos — 1 marker por trecho, popup lista os segmentos.
    syncCamada({
      map,
      popup,
      grupo: markersRef.current.trechos,
      ativo: camadasAtivas.trechos,
      itens: trechos.map((t) => ({
        id: t.id,
        latitude: t.latitude,
        longitude: t.longitude,
        cor: CAMADA_COR.trechos,
        buildPopup: () => buildTrechoPopup(t),
      })),
    });

    // Camada Alertas — só os georreferenciados (pilha, hoje).
    syncCamada({
      map,
      popup,
      grupo: markersRef.current.alertas,
      ativo: camadasAtivas.alertas,
      itens: alertasComGeo.map((a) => ({
        id: a.id,
        latitude: a.latitude,
        longitude: a.longitude,
        cor: corAlerta(a.tone),
        buildPopup: () => buildAlertaPopup(a),
      })),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obraNc, trechos, alertas, camadasAtivas]);

  function toggleCamada(camada: CamadaId) {
    setCamadasAtivas((prev) => ({ ...prev, [camada]: !prev[camada] }));
  }

  const contagem: Record<CamadaId, number> = {
    nc: obraNc?.latitude != null ? 1 : 0,
    trechos: trechos.length,
    alertas: alertasComGeo.length,
  };

  if (!BASEMAPS.ruas) {
    return (
      <div
        className="flex flex-col items-center justify-center bg-parchment border border-data rounded-card px-4 text-center"
        style={{ height }}
        data-testid="home-map-fallback"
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
    <div className="relative" style={{ height }} data-testid="home-map-wrap">
      {/* position INLINE, não via classe Tailwind: o CSS do próprio
          maplibregl (`.maplibregl-map { position: relative }`) carrega depois
          do bundle do Tailwind, vence a cascata por ordem e colapsa o
          container para ~1.6px. Mesmo bug já corrigido em MapasConsolidado
          (PR #44) e Jazida/PilhaMapPanel (PR #45). */}
      <div
        ref={containerRef}
        className="rounded-card border border-data overflow-hidden"
        style={{ position: "absolute", inset: 0 }}
        data-testid="home-map"
      />

      {/* Overlay de camadas + basemap — canto superior esquerdo, por cima do mapa. */}
      <div className="absolute top-3 left-3 flex flex-col gap-3.5 lg:gap-2 z-10" data-testid="home-map-camadas">
        {(Object.keys(CAMADA_COR) as CamadaId[]).map((camada) => (
          <ChipCamada
            key={camada}
            cor={CAMADA_COR[camada]}
            ativo={camadasAtivas[camada]}
            onClick={() => toggleCamada(camada)}
            testId={`home-map-toggle-${camada}`}
            sobreMapa
          >
            {rotuloCamada(camada, verRelatorios)} ({contagem[camada]})
          </ChipCamada>
        ))}
      </div>

      {/* D-291: no celular os chips (esquerda) e o seletor (direita) se cruzavam; o seletor desce para
          acima da faixa de créditos do mapa, que não pode ficar coberta. */}
      <div className="absolute bottom-14 left-3 lg:bottom-auto lg:left-auto lg:top-3 lg:right-14 flex gap-1 z-10" data-testid="home-map-basemap" role="group" aria-label="Basemap">
        {(["ruas", "satelite"] as BasemapId[]).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setBasemap(id)}
            data-testid={`home-map-basemap-${id}`}
            data-ativo={basemap === id}
            className={basemap === id ? "btn btn-fill btn-sm" : "btn btn-outline btn-sm bg-paper/95"}
          >
            {id === "ruas" ? "Ruas" : "Satélite"}
          </button>
        ))}
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Sincronização de camada (marker DOM + popup no click)
// ----------------------------------------------------------------------------

interface CamadaItem {
  id: string;
  latitude: number;
  longitude: number;
  cor: string;
  buildPopup: () => HTMLElement;
}

/** Exportada só para o teste do clique no marcador. */
export function syncCamada(params: {
  map: maplibregl.Map;
  popup: maplibregl.Popup;
  grupo: Map<string, maplibregl.Marker>;
  ativo: boolean;
  itens: CamadaItem[];
}) {
  const { map, popup, grupo, ativo, itens } = params;
  const idsAtivos = new Set(ativo ? itens.map((i) => i.id) : []);

  for (const [id, marker] of grupo.entries()) {
    if (!idsAtivos.has(id)) {
      marker.remove();
      grupo.delete(id);
    }
  }

  if (!ativo) return;

  itens.forEach((item) => {
    if (grupo.has(item.id)) return;
    const el = document.createElement("div");
    el.style.width = "14px";
    el.style.height = "14px";
    el.style.borderRadius = "50%";
    el.style.backgroundColor = item.cor;
    el.style.border = "2px solid white";
    el.style.boxShadow = "0 1px 4px rgba(0,0,0,0.4)";
    el.style.cursor = "pointer";
    el.dataset.markerId = item.id;
    el.addEventListener("click", (e) => {
      // O clique não pode subir até o mapa: o balão tem `closeOnClick` e fecharia no mesmo instante.
      e.stopPropagation();
      popup.setLngLat([item.longitude, item.latitude]).setDOMContent(item.buildPopup()).addTo(map);
    });

    const marker = new maplibregl.Marker({ element: el }).setLngLat([item.longitude, item.latitude]).addTo(map);
    grupo.set(item.id, marker);
  });
}

// ----------------------------------------------------------------------------
// Conteúdo dos popups — DOM puro (sem innerHTML — só textContent).
// ----------------------------------------------------------------------------

function popupShell(): { root: HTMLDivElement; title: HTMLDivElement; body: HTMLDivElement } {
  const root = document.createElement("div");
  root.className = "font-sans text-app-body text-forest-ink";
  const title = document.createElement("div");
  title.className = "font-bold text-app-card mb-1.5";
  const body = document.createElement("div");
  body.className = "flex flex-col gap-1";
  root.appendChild(title);
  root.appendChild(body);
  return { root, title, body };
}

function buildNcPopup(obraNc: MapaObraNc): HTMLElement {
  const { root, title, body } = popupShell();
  title.textContent = obraNc.nome;
  const texto = textoPopupNc(obraNc);
  if (texto) {
    const linha = document.createElement("div");
    linha.textContent = texto;
    body.appendChild(linha);
  }
  return root;
}

function buildAlertaPopup(alerta: HomeAlerta): HTMLElement {
  const { root, title, body } = popupShell();
  title.textContent = alerta.titulo;
  const motivo = document.createElement("div");
  motivo.className = "text-lichen";
  motivo.textContent = alerta.motivo;
  body.appendChild(motivo);
  const link = document.createElement("a");
  link.href = alerta.href;
  link.className = "text-forest-ink underline mt-1 inline-block";
  link.textContent = "Ver detalhe";
  body.appendChild(link);
  return root;
}

/** Cor por marginal existe (sólida) vs previsto (opacidade reduzida) — legenda pedida na Fase 8. */
function marginalDot(existe: boolean, previsto: boolean): HTMLSpanElement {
  const dot = document.createElement("span");
  dot.style.display = "inline-block";
  dot.style.width = "8px";
  dot.style.height = "8px";
  dot.style.borderRadius = "50%";
  dot.style.marginRight = "4px";
  dot.style.backgroundColor = existe || previsto ? CHART_COLORS.okDot : CHART_COLORS.mist;
  dot.style.opacity = existe ? "1" : previsto ? "0.4" : "0.25";
  return dot;
}

function buildSegmentoLinha(s: HomeSegmentoResumo): HTMLDivElement {
  const linha = document.createElement("div");
  linha.className = "text-app-label border-t border-data pt-1.5 mt-1.5 first:border-t-0 first:pt-0 first:mt-0";

  const cabecalho = document.createElement("div");
  cabecalho.className = "font-medium";
  cabecalho.textContent = `#${s.ordem} · km ${s.kmRefInicial}–${s.kmRefFinal} · ${SEGMENTO_TIPO_PISTA_LABEL[s.tipoPista]}`;
  linha.appendChild(cabecalho);

  const marginais = document.createElement("div");
  marginais.className = "flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-lichen";

  const sul = document.createElement("span");
  sul.appendChild(marginalDot(s.marginalSulExiste, s.previsaoMarginalSul));
  sul.appendChild(document.createTextNode(s.marginalSulExiste ? "Marginal sul" : s.previsaoMarginalSul ? "Marginal sul (prevista)" : "Sem marginal sul"));
  marginais.appendChild(sul);

  const norte = document.createElement("span");
  norte.appendChild(marginalDot(s.marginalNorteExiste, s.previsaoMarginalNorte));
  norte.appendChild(document.createTextNode(s.marginalNorteExiste ? "Marginal norte" : s.previsaoMarginalNorte ? "Marginal norte (prevista)" : "Sem marginal norte"));
  marginais.appendChild(norte);

  linha.appendChild(marginais);

  if (s.previsaoDuplicacao) {
    const dup = document.createElement("div");
    dup.className = "text-lichen mt-0.5";
    dup.textContent = "Duplicação prevista";
    linha.appendChild(dup);
  }

  return linha;
}

function buildTrechoPopup(trecho: HomeTrecho): HTMLElement {
  const { root, title, body } = popupShell();
  title.textContent =
    trecho.tipo === "linear"
      ? `${trecho.rodovia} · km ${trecho.kmInicial}–${trecho.kmFinal}`
      : `${trecho.rodovia} · km ${trecho.kmInicial} (pontual)`;

  if (trecho.segmentos.length === 0) {
    const vazio = document.createElement("div");
    vazio.className = "text-lichen";
    vazio.textContent = "Sem segmentos cadastrados.";
    body.appendChild(vazio);
  } else {
    trecho.segmentos.forEach((s) => body.appendChild(buildSegmentoLinha(s)));
  }

  return root;
}
