"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import type * as GeoJSON from "geojson";
import { useAplicarBasemap, useBasemap, type BasemapId } from "@/lib/hooks/useBasemap";
import {
  CAMADAS_ANALITICAS_META,
  CAMADAS_ENTIDADE_META,
  type CamadaAnaliticaId,
  type CamadaAnaliticaMeta,
  type CamadaEntidadeId,
  type CamadasAnaliticasData,
  type CamadasEntidadeData,
  type FiltroTemporal,
  type PontoBolha,
  type PontoCalor,
  type PontoCamada,
} from "@/lib/mapas/camadas_analiticas/types";
import {
  agregarAplicacaoCalor,
  agregarEnsaiosPorLaboratorio,
  agregarNcsPorObra,
  agregarNfePorUsina,
  agregarProducaoEmpreiteiraCalor,
  agregarProducaoPorUsina,
  agregarRapPorPatio,
  resumirUnidades,
} from "@/lib/mapas/camadas_analiticas/agregacao";
import {
  FOREST_INTENSITY_RAMP,
  buildColorExpression,
  buildWeightExpression,
  computeWeightDomain,
} from "@/components/ui/MapLibreHeatmapLayer";
import {
  resolverJanela,
  type JanelaResolvida,
} from "@/lib/mapas/camadas_analiticas/janela";
import { CartaoFuro } from "@/components/sondagem/CartaoFuro";
import { BalaoFixo } from "@/components/ui/BalaoFixo";
import { FiltroTemporalControl } from "./FiltroTemporalControl";
import { ChipCamada } from "./ChipCamada";

/**
 * MapaCamadas — engine WebGL das camadas do /mapas (T-154..T-157).
 *
 * Escala-alvo de milhares de pontos por camada: em vez de markers DOM (um
 * node por ponto, como MapasConsolidado), cada camada vira 1 GeoJSONSource
 * + 1 layer renderizada na GPU. Consequência: layers WebGL FAZEM parte do
 * style — `setStyle` (troca de basemap) as descarta, então o listener
 * `styledata` re-adiciona sources/layers após cada troca (markers DOM
 * sobrevivem ao setStyle por não pertencerem ao style; aqui não).
 *
 * Camadas de ENTIDADE (T-154): 1 ponto = 1 registro, `circle` fixo.
 * Camadas ANALÍTICAS (T-155..T-157): eventos brutos chegam sem agregação e
 * são reagregados client-side a cada mudança do filtro temporal (`useMemo`
 * das `agregar*`); `bolha` = circle com raio ∝ sqrt(valor), `calor` =
 * layer heatmap nativa com peso normalizado pelo domínio do dataset.
 *
 * Interação: popup ao clicar no ponto (label/detalhe + link quando a
 * entidade tem página própria). Handlers por layerId são delegados pelo
 * mapa — sobrevivem ao setStyle desde que a layer recriada tenha o mesmo
 * id. Camadas de calor não têm popup (densidade não é feature clicável).
 *
 * Exceção (T-281): a camada Sondagens não usa popup. Hover mostra o balão do
 * furo (`BalaoFixo` + `CartaoFuro`); clique o fixa; clique no mapa vazio,
 * "Fechar" ou Escape o limpa. Só por mouse/toque: /mapas não tem lista.
 */


const SOURCE_PREFIX = "camada-src-";
const LAYER_PREFIX = "camada-layer-";
const LAYER_SONDAGENS = LAYER_PREFIX + "sondagens";

/**
 * T-159 fatia 4 — os chips das camadas entram escalonados (entidades e
 * depois analíticas, numa sequência só), em vez de aparecerem todos juntos.
 *
 * A alternativa de fazer a própria layer WebGL surgir com fade foi descartada:
 * `visibility` é binária, então um fade exigiria manter a layer `visible` com
 * `circle-opacity` em 0 — e uma layer invisível continua respondendo ao clique,
 * o que abriria popup em ponto que o usuário desligou.
 */
const CAMADA_STAGGER_MS = 30;

function toFeatureCollection(
  pontos: readonly PontoCamada[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: pontos.map((p) => ({
      type: "Feature",
      id: p.id,
      properties: { label: p.label, detalhe: p.detalhe, href: p.href, ponto_id: p.id },
      geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
    })),
  };
}

function toFeatureCollectionBolha(
  pontos: readonly PontoBolha[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: pontos.map((p) => ({
      type: "Feature",
      id: p.id,
      properties: { label: p.label, detalhe: p.detalhe, href: p.href, valor: p.valor },
      geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
    })),
  };
}

function toFeatureCollectionCalor(
  pontos: readonly PontoCalor[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: pontos.map((p) => ({
      type: "Feature",
      id: p.id,
      properties: { peso: p.peso },
      geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
    })),
  };
}

/** As três situações de NC saem do mesmo ponto (a obra): deslocadas para os lados, uma não cobre a outra. */
const DESLOCAMENTO_BOLHA: Partial<Record<CamadaAnaliticaId, [number, number]>> = {
  ncs_canceladas: [-18, 0],
  ncs_encerradas: [18, 0],
};

/** Bolha: raio ∝ sqrt(valor) (achata outliers; stops calibrados numa faixa
 * Brasil-típica por período — ajustar se dados reais destoarem muito). */
function makeBolhaLayer(
  layerId: string,
  sourceId: string,
  cor: string,
  deslocamento: [number, number] = [0, 0]
): maplibregl.CircleLayerSpecification {
  return {
    id: layerId,
    type: "circle",
    source: sourceId,
    paint: {
      "circle-color": cor,
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["sqrt", ["get", "valor"]],
        0, 6,
        7, 10, // sqrt(50)
        22, 20, // sqrt(500)
        71, 34, // sqrt(5000)
      ],
      "circle-opacity": 0.55,
      "circle-translate": deslocamento,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1.5,
    },
  };
}

/** Calor: mesmo paint do MapLibreHeatmapLayer (T-28) — rampa forest de um
 * matiz só, peso normalizado [0,1] pelo domínio do dataset atual. */
function makeCalorLayer(
  layerId: string,
  sourceId: string,
  data: GeoJSON.FeatureCollection<GeoJSON.Point>
): maplibregl.HeatmapLayerSpecification {
  return {
    id: layerId,
    type: "heatmap",
    source: sourceId,
    paint: {
      "heatmap-weight": buildWeightExpression("peso", computeWeightDomain(data, "peso")),
      "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 1, 9, 3],
      "heatmap-color": buildColorExpression(FOREST_INTENSITY_RAMP),
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 8, 9, 32],
      "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.8, 12, 0.6],
    },
  };
}

/**
 * Defaults das de entidade: todas ligadas, exceto "Sondagens" — acervo denso
 * (milhares de furos ao longo da rodovia) que poluiria o mapa de gestão; o
 * usuário liga quando quer. Mesmo critério das analíticas abaixo.
 */
const ENTIDADES_DESLIGADAS_POR_PADRAO: readonly CamadaEntidadeId[] = ["sondagens"];

function todasAtivas(): Record<CamadaEntidadeId, boolean> {
  return Object.fromEntries(
    CAMADAS_ENTIDADE_META.map((m) => [m.id, !ENTIDADES_DESLIGADAS_POR_PADRAO.includes(m.id)])
  ) as Record<
    CamadaEntidadeId,
    boolean
  >;
}

/**
 * Defaults das analíticas: produção de usinas ligada (status quo T-155), as
 * outras desligadas — ligar tudo de início poluiria o mapa de gestão.
 */
function analiticasDefaults(): Record<CamadaAnaliticaId, boolean> {
  return Object.fromEntries(
    CAMADAS_ANALITICAS_META.map((m) => [m.id, m.id === "producao_usinas"])
  ) as Record<CamadaAnaliticaId, boolean>;
}

const ANALITICAS_VAZIAS: CamadasAnaliticasData = {
  producao_usinas: [],
  ncs_tratamento: [],
  ncs_encerradas: [],
  ncs_canceladas: [],
  rap_patios: [],
  aplicacao_massa: [],
  nfe_usinas: [],
  producao_empreiteira: [],
  ensaios_laboratorio: [],
};

export interface MapaCamadasProps {
  camadas: CamadasEntidadeData;
  /** Eventos brutos das 9 camadas analíticas (1 evento = 1 registro) —
   * carregados de uma vez (`loadCamadasAnaliticas`) e agregados no client. */
  analiticas?: CamadasAnaliticasData;
  /**
   * T-49: janela já resolvida no servidor a partir de `?de=&ate=`. É ela que
   * recortou as queries — o filtro client abaixo reaplica sobre o mesmo
   * recorte (garante que o que a tela mostra bate com o que foi pedido, mesmo
   * em borda de dia) e escreve na URL para pedir um recorte novo.
   */
  janela?: JanelaResolvida;
  /** Centro inicial [lng, lat] — tipicamente a obra ativa; null = fallback São Paulo. */
  center?: [number, number] | null;
  height?: number;
}

/** Furo sob o mouse/toque na camada Sondagens (id da sondagem + código para o cabeçalho). */
interface FuroBalao {
  id: string;
  codigo: string;
}

function furoDoEvento(e: { features?: { properties?: unknown }[] }): FuroBalao | null {
  const p = e.features?.[0]?.properties as { ponto_id?: string; label?: string } | undefined;
  return p?.ponto_id ? { id: p.ponto_id, codigo: p.label ?? "" } : null;
}

const JANELA_FALLBACK: JanelaResolvida = resolverJanela({ inicio: null, fim: null });

export function MapaCamadas({
  camadas,
  analiticas = ANALITICAS_VAZIAS,
  janela = JANELA_FALLBACK,
  center = null,
  height = 560,
}: MapaCamadasProps) {
  const router = useRouter();

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [hoverFuro, setHoverFuro] = useState<FuroBalao | null>(null);
  const [fixadoFuro, setFixadoFuro] = useState<FuroBalao | null>(null);
  // Última foto de dados/visibilidade — o listener `styledata` (re-add pós-setStyle)
  // executa fora do ciclo de render do React e lê daqui.
  const dataRef = useRef<CamadasEntidadeData>(camadas);
  const visibilidadeRef = useRef<Record<CamadaEntidadeId, boolean>>(todasAtivas());
  const bolhasRef = useRef<Record<string, readonly PontoBolha[]>>({});
  const caloresRef = useRef<Record<string, readonly PontoCalor[]>>({});
  const analiticasVisRef = useRef<Record<CamadaAnaliticaId, boolean>>(analiticasDefaults());

  const { BASEMAPS, basemap, setBasemap } = useBasemap();
  const [camadasAtivas, setCamadasAtivas] = useState<Record<CamadaEntidadeId, boolean>>(
    todasAtivas
  );
  const [analiticasAtivas, setAnaliticasAtivas] =
    useState<Record<CamadaAnaliticaId, boolean>>(analiticasDefaults);
  // T-49: a janela é server state (URL), não client state. O filtro exibido é
  // sempre o que o servidor de fato consultou — nunca um range que a tela
  // mostra mas a query não aplicou.
  const filtroTemporal: FiltroTemporal = useMemo(
    () => ({ inicio: janela.inicio, fim: janela.fim }),
    [janela.inicio, janela.fim]
  );

  const setFiltroTemporal = (proximo: FiltroTemporal) => {
    const params = new URLSearchParams();
    if (proximo.inicio) params.set("de", proximo.inicio);
    if (proximo.fim) params.set("ate", proximo.fim);
    const qs = params.toString();
    // `scroll: false` — trocar o período não deve jogar a página pro topo e
    // tirar o mapa da vista.
    router.push(qs ? `/mapas?${qs}` : "/mapas", { scroll: false });
  };

  // Agregação das 7 bolhas — roda a cada mudança de filtro/dados, em memória.
  // Record completo sobre os 9 ids: camadas de calor entram com [] (sem
  // bolha), o que deixa o index por meta.id type-safe sem casts.
  const bolhas = useMemo<Record<CamadaAnaliticaId, readonly PontoBolha[]>>(
    () => ({
      producao_usinas: agregarProducaoPorUsina(analiticas.producao_usinas, filtroTemporal),
      ncs_tratamento: agregarNcsPorObra(analiticas.ncs_tratamento, filtroTemporal, "ncs_tratamento"),
      ncs_encerradas: agregarNcsPorObra(analiticas.ncs_encerradas, filtroTemporal, "ncs_encerradas"),
      ncs_canceladas: agregarNcsPorObra(analiticas.ncs_canceladas, filtroTemporal, "ncs_canceladas"),
      rap_patios: agregarRapPorPatio(analiticas.rap_patios, filtroTemporal),
      aplicacao_massa: [],
      nfe_usinas: agregarNfePorUsina(analiticas.nfe_usinas, filtroTemporal),
      producao_empreiteira: [],
      ensaios_laboratorio: agregarEnsaiosPorLaboratorio(
        analiticas.ensaios_laboratorio,
        filtroTemporal
      ),
    }),
    [analiticas, filtroTemporal]
  );

  // Agregação dos 2 calores + resumo por unidades do chip da empreiteira.
  // Camadas de bolha entram com [] (sem ponto de calor) — ver `bolhas`.
  const calores = useMemo<Record<CamadaAnaliticaId, readonly PontoCalor[]>>(
    () => ({
      producao_usinas: [],
      ncs_tratamento: [],
      ncs_encerradas: [],
      ncs_canceladas: [],
      rap_patios: [],
      aplicacao_massa: agregarAplicacaoCalor(analiticas.aplicacao_massa, filtroTemporal),
      nfe_usinas: [],
      producao_empreiteira: agregarProducaoEmpreiteiraCalor(
        analiticas.producao_empreiteira,
        filtroTemporal
      ),
      ensaios_laboratorio: [],
    }),
    [analiticas, filtroTemporal]
  );
  const resumoEmpreiteira = useMemo(
    () => resumirUnidades(analiticas.producao_empreiteira, filtroTemporal),
    [analiticas, filtroTemporal]
  );

  useEffect(() => {
    if (!containerRef.current || !BASEMAPS.ruas || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASEMAPS.ruas,
      center: center ?? [-46.6, -23.5],
      zoom: center ? 11 : 5,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    mapRef.current = map;

    const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true, offset: 12 });

    /** Idempotente: guards getSource/getLayer permitem re-chamar após setStyle. */
    function addCamadas() {
      const dados = dataRef.current;
      for (const meta of CAMADAS_ENTIDADE_META) {
        const sourceId = SOURCE_PREFIX + meta.id;
        const layerId = LAYER_PREFIX + meta.id;
        const data = toFeatureCollection(dados[meta.id]);
        const source = map.getSource(sourceId);
        if (source instanceof maplibregl.GeoJSONSource) {
          source.setData(data);
        } else if (!source) {
          map.addSource(sourceId, { type: "geojson", data });
        }
        if (!map.getLayer(layerId)) {
          map.addLayer({
            id: layerId,
            type: "circle",
            source: sourceId,
            paint: {
              "circle-color": meta.cor,
              "circle-radius": 6,
              "circle-opacity": 0.9,
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 1.5,
            },
          });
          map.setLayoutProperty(
            layerId,
            "visibility",
            visibilidadeRef.current[meta.id] ? "visible" : "none"
          );
        }
      }

      // Analíticas: calor ANTES das bolhas — círculos precisam ficar acima
      // do heatmap para continuarem clicáveis quando ambos estão ligados.
      for (const meta of CAMADAS_ANALITICAS_META) {
        const sourceId = SOURCE_PREFIX + meta.id;
        const layerId = LAYER_PREFIX + meta.id;
        const source = map.getSource(sourceId);
        if (meta.tipo === "calor") {
          const data = toFeatureCollectionCalor(caloresRef.current[meta.id] ?? []);
          if (source instanceof maplibregl.GeoJSONSource) {
            source.setData(data);
          } else if (!source) {
            map.addSource(sourceId, { type: "geojson", data });
          }
          if (!map.getLayer(layerId)) {
            map.addLayer(makeCalorLayer(layerId, sourceId, data));
            map.setLayoutProperty(
              layerId,
              "visibility",
              analiticasVisRef.current[meta.id] ? "visible" : "none"
            );
          }
        }
      }
      for (const meta of CAMADAS_ANALITICAS_META) {
        if (meta.tipo !== "bolha") continue;
        const sourceId = SOURCE_PREFIX + meta.id;
        const layerId = LAYER_PREFIX + meta.id;
        const data = toFeatureCollectionBolha(bolhasRef.current[meta.id] ?? []);
        const source = map.getSource(sourceId);
        if (source instanceof maplibregl.GeoJSONSource) {
          source.setData(data);
        } else if (!source) {
          map.addSource(sourceId, { type: "geojson", data });
        }
        if (!map.getLayer(layerId)) {
          map.addLayer(makeBolhaLayer(layerId, sourceId, meta.cor, DESLOCAMENTO_BOLHA[meta.id]));
          map.setLayoutProperty(
            layerId,
            "visibility",
            analiticasVisRef.current[meta.id] ? "visible" : "none"
          );
        }
      }
    }

    map.on("load", addCamadas);
    // setStyle descarta as layers WebGL — re-adiciona quando o novo style está pronto.
    map.on("styledata", () => {
      if (map.isStyleLoaded()) addCamadas();
    });

    // Popup: conteúdo via DOM API (textContent) — sem innerHTML, labels são
    // dados do tenant e não precisam de marcação. Link usa router.push (sem
    // full reload do App Router). Entidades + bolhas analíticas; camadas de
    // calor ficam de fora (densidade não é feature clicável).
    const layerIds = [
      ...CAMADAS_ENTIDADE_META.map((m) => LAYER_PREFIX + m.id),
      ...CAMADAS_ANALITICAS_META.filter((m) => m.tipo === "bolha").map(
        (m) => LAYER_PREFIX + m.id
      ),
    ];
    for (const layerId of layerIds) {
      map.on("mouseenter", layerId, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = "";
      });
      if (layerId === LAYER_SONDAGENS) {
        map.on("mouseenter", layerId, (e) => setHoverFuro(furoDoEvento(e)));
        map.on("mouseleave", layerId, () => setHoverFuro(null));
        map.on("click", layerId, (e) => {
          popup.remove();
          setFixadoFuro(furoDoEvento(e));
        });
        continue;
      }
      map.on("click", layerId, (e) => {
        popup.remove();
        setFixadoFuro(null);
        const feature = e.features?.[0];
        const geometry = feature?.geometry;
        if (!geometry || geometry.type !== "Point") return;
        const props = (feature.properties ?? {}) as {
          label?: string | null;
          detalhe?: string | null;
          href?: string | null;
        };

        const el = document.createElement("div");
        el.className = "space-y-1 max-w-[220px]";
        const titulo = document.createElement("div");
        titulo.className = "font-sans font-semibold text-sm text-forest-ink";
        titulo.textContent = props.label ?? "";
        el.appendChild(titulo);
        if (props.detalhe) {
          const detalhe = document.createElement("div");
          detalhe.className = "text-app-label text-lichen";
          detalhe.textContent = props.detalhe;
          el.appendChild(detalhe);
        }
        if (props.href) {
          const href = props.href;
          const link = document.createElement("a");
          link.href = href;
          link.className = "block text-app-label font-semibold text-forest-ink underline";
          link.textContent = "Ver detalhes";
          link.addEventListener("click", (ev) => {
            ev.preventDefault();
            popup.remove();
            router.push(href);
          });
          el.appendChild(link);
        }
        popup.setLngLat(geometry.coordinates as [number, number]).setDOMContent(el).addTo(map);
      });
    }

    // Mapa vazio: limpa o balão fixado (clique em furo é tratado acima).
    map.on("click", (e) => {
      if (map.getLayer(LAYER_SONDAGENS) && map.queryRenderedFeatures(e.point, { layers: [LAYER_SONDAGENS] }).length === 0) {
        setFixadoFuro(null);
      }
    });

    return () => {
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sincroniza dados (prop) nas sources já criadas — se o style ainda não
  // carregou, o handler `load`/`styledata` constrói com dataRef atualizado.
  useEffect(() => {
    dataRef.current = camadas;
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    for (const meta of CAMADAS_ENTIDADE_META) {
      const source = map.getSource(SOURCE_PREFIX + meta.id);
      if (source instanceof maplibregl.GeoJSONSource) {
        source.setData(toFeatureCollection(camadas[meta.id]));
      }
    }
  }, [camadas]);

  // Visibilidade por camada — layout property, sem tocar nos dados.
  useEffect(() => {
    visibilidadeRef.current = camadasAtivas;
    const map = mapRef.current;
    if (!map) return;
    for (const meta of CAMADAS_ENTIDADE_META) {
      const layerId = LAYER_PREFIX + meta.id;
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(
          layerId,
          "visibility",
          camadasAtivas[meta.id] ? "visible" : "none"
        );
      }
    }
  }, [camadasAtivas]);

  // Analíticas: reagrega (useMemo das `agregar*`) e resincroniza as sources
  // sempre que os dados brutos ou o filtro mudam. O peso do calor é
  // recalibrado junto — o domínio [min,max] muda com o range temporal.
  useEffect(() => {
    bolhasRef.current = bolhas;
    caloresRef.current = calores;
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    for (const meta of CAMADAS_ANALITICAS_META) {
      const sourceId = SOURCE_PREFIX + meta.id;
      const layerId = LAYER_PREFIX + meta.id;
      const source = map.getSource(sourceId);
      if (!(source instanceof maplibregl.GeoJSONSource)) continue;
      if (meta.tipo === "bolha") {
        source.setData(toFeatureCollectionBolha(bolhas[meta.id]));
      } else {
        const data = toFeatureCollectionCalor(calores[meta.id]);
        source.setData(data);
        if (map.getLayer(layerId)) {
          map.setPaintProperty(
            layerId,
            "heatmap-weight",
            buildWeightExpression("peso", computeWeightDomain(data, "peso"))
          );
        }
      }
    }
  }, [bolhas, calores]);

  useEffect(() => {
    analiticasVisRef.current = analiticasAtivas;
    const map = mapRef.current;
    if (!map) return;
    for (const meta of CAMADAS_ANALITICAS_META) {
      const layerId = LAYER_PREFIX + meta.id;
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(
          layerId,
          "visibility",
          analiticasAtivas[meta.id] ? "visible" : "none"
        );
      }
    }
  }, [analiticasAtivas]);

  useAplicarBasemap(mapRef, BASEMAPS[basemap]);

  function toggleCamada(id: CamadaEntidadeId) {
    setCamadasAtivas((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleAnalitica(id: CamadaAnaliticaId) {
    setAnaliticasAtivas((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  /** Contagem do chip: nº de bolhas (entidades agregadas) ou de eventos de calor. */
  function contagemAnalitica(meta: CamadaAnaliticaMeta): number {
    return meta.tipo === "bolha" ? bolhas[meta.id].length : calores[meta.id].length;
  }

  // Camada desligada não mantém balão (layer invisível também não emite eventos).
  const furoExibido = camadasAtivas.sondagens ? fixadoFuro ?? hoverFuro : null;

  if (!BASEMAPS.ruas) {
    return (
      <div
        className="flex flex-col items-center justify-center bg-parchment border border-data rounded-card px-4 text-center"
        style={{ height }}
        data-testid="mapas-entidade-fallback"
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
      <FiltroTemporalControl
        valor={filtroTemporal}
        onChange={setFiltroTemporal}
        janela={janela}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" data-testid="mapas-entidade-camadas">
          {CAMADAS_ENTIDADE_META.map((meta, i) => (
            <span
              key={meta.id}
              className="animate-page-enter inline-flex"
              style={{ animationDelay: `${i * CAMADA_STAGGER_MS}ms` }}
            >
              <ChipCamada
                cor={meta.cor}
                ativo={camadasAtivas[meta.id]}
                onClick={() => toggleCamada(meta.id)}
                testId={`mapas-entidade-toggle-${meta.id}`}
              >
                {meta.label} ({camadas[meta.id].length})
              </ChipCamada>
            </span>
          ))}
        </div>

        <div
          className="flex gap-1"
          data-testid="mapas-entidade-basemap"
          role="group"
          aria-label="Basemap"
        >
          {(["ruas", "satelite"] as BasemapId[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setBasemap(id)}
              data-testid={`mapas-entidade-basemap-${id}`}
              data-ativo={basemap === id}
              className={basemap === id ? "btn btn-fill btn-sm" : "btn btn-outline btn-sm"}
            >
              {id === "ruas" ? "Ruas" : "Satélite"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2" data-testid="mapas-analitica-camadas">
        {CAMADAS_ANALITICAS_META.map((meta, i) => (
          <span
            key={meta.id}
            className="animate-page-enter inline-flex"
            style={{
              animationDelay: `${(CAMADAS_ENTIDADE_META.length + i) * CAMADA_STAGGER_MS}ms`,
            }}
          >
            <ChipCamada
              cor={meta.cor}
              ativo={analiticasAtivas[meta.id]}
              onClick={() => toggleAnalitica(meta.id)}
              testId={`mapas-analitica-toggle-${meta.id}`}
            >
              {meta.id === "producao_empreiteira"
                ? `${meta.label}${resumoEmpreiteira ? ` · ${resumoEmpreiteira}` : " (0 etapas)"}`
                : `${meta.label} (${contagemAnalitica(meta)})`}
            </ChipCamada>
          </span>
        ))}
      </div>

      <div className="relative" style={{ height }} data-testid="mapas-entidade-wrap" onMouseLeave={() => setHoverFuro(null)}>
        <div
          ref={containerRef}
          className="rounded-card border border-data overflow-hidden"
          style={{ position: "absolute", inset: 0 }}
          data-testid="mapas-entidade-map"
        />
        {furoExibido && (
          <BalaoFixo rotulo="Furo de sondagem" onFechar={() => { setFixadoFuro(null); setHoverFuro(null); }}>
            <CartaoFuro
              id={furoExibido.id}
              fixado={fixadoFuro?.id === furoExibido.id}
              onFechar={() => setFixadoFuro(null)}
              previa={furoExibido.codigo ? { codigo: furoExibido.codigo } : undefined}
            />
          </BalaoFixo>
        )}
      </div>
    </div>
  );
}
