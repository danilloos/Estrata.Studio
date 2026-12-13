"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { maptilerStyleUrl } from "@/lib/maptiler";
import { enquadramento, obrasParaGeoJson, type ObraEscolha, type SituacaoObra } from "@/lib/domain/obra/escolha";
import type { Enquadramento, NomeNivel } from "@/lib/domain/obra/hierarquia";
import {
  acaoAbrir, enquadramentoPontos, pontosParaGeoJson,
  type AcaoAbrir, type CamadaId, type PontoMaterial, type Vista,
} from "@/lib/domain/obra/pontos";
import { BalaoObra, BalaoPonto } from "./BalaoMapa";
import { ControleVista, type EstadoPontos } from "./ControleVista";
import { IconeUi } from "./IconeUi";
import { SegmentoDeslizante } from "./SegmentoDeslizante";
import { useTelaLarga } from "./useTelaLarga";
import { LegendaMapa, type TipoLegenda } from "./LegendaMapa";
import { estilosPresentes } from "./legenda_traco";
import {
  CAMADAS_OBRA_CLICAVEIS, CAMADA_NIVEL_TOQUE, CAMADA_PONTOS_CLICAVEL, EH_LINHA, EH_MARCADOR, FALLBACK_STYLE, PADDING_BASE_PX, ZERO_CAMADAS,
  adicionarCamadaPontos, adicionarCamadasNiveis, adicionarCamadasObras, aplicarNivel, aplicarVista, ehNivelObra, enquadrar, filtroDestaque, folgaBase,
  filtroPontoDestaque, idDe,
} from "./mapa_camadas";

/** Linha de nível tocada: ids que bastam para o painel montar o novo estado. */
export interface AlvoNivel { projetoId: string; loteChave: string; thId: string }
const VAZIO_GEO: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export interface EscolhaObraMapaProps {
  obras: ObraEscolha[];
  contagem: Record<SituacaoObra, number>;
  situacoesAtivas: SituacaoObra[];
  onAlternarSituacao: (s: SituacaoObra) => void;
  destacada: string | null;
  onDestacar: (id: string | null) => void;
  onEntrar: (id: string) => void;
  entrando: string | null;
  /** Legenda de tipos (T-212); ausente = só a legenda de situação. */
  tipos?: TipoLegenda[];
  tiposAtivos?: string[];
  onAlternarTipo?: (token: string) => void;
  /** Vista de investigação e materiais (T-212); sem `onMudarVista` o mapa só mostra obras. */
  vista?: Vista;
  onMudarVista?: (v: Vista) => void;
  pontos?: PontoMaterial[];
  contagemCamadas?: Record<CamadaId, number>;
  camadasAtivas?: CamadaId[];
  onAlternarCamada?: (c: CamadaId) => void;
  estadoPontos?: EstadoPontos;
  onRecarregarPontos?: () => void;
  pontoDestacado?: string | null;
  obraAtiva?: { id: string; projeto_id: string } | null;
  onAbrirPonto?: (a: AcaoAbrir) => void;
  /** T-281: nível da escolha; "obra" (padrão) esconde as linhas dos níveis. */
  nivel?: NomeNivel;
  /** Linhas dos TH coloridas pelo nível; ausente = mapa sem níveis. */
  niveisGeo?: GeoJSON.FeatureCollection;
  /** Texto da dica por grupo: `projeto|lote` nos níveis de lote, id do TH no nível de TH. */
  dicasNivel?: Record<string, string>;
  /** Caixa do nível; ausente = caixa das obras (como antes); null = não reenquadrar. */
  caixaNivel?: Enquadramento | null;
  /** Clique numa linha de nível: desce um nível. */
  onEntrarNivel?: (alvo: AlvoNivel) => void;
}

type BasemapId = "ruas" | "satelite";
const OPCOES_BASEMAP = [
  { valor: "ruas", rotulo: "Ruas", icone: <IconeUi nome="ruas" size={14} /> },
  { valor: "satelite", rotulo: "Satélite", icone: <IconeUi nome="satelite" size={14} /> },
] as const;

export default function EscolhaObraMapa(props: EscolhaObraMapaProps) {
  const {
    obras, contagem, situacoesAtivas, onAlternarSituacao, destacada, onDestacar, onEntrar, entrando,
    tipos = [], tiposAtivos = [], onAlternarTipo, vista = "obras", onMudarVista, pontos = [],
    contagemCamadas = ZERO_CAMADAS, camadasAtivas = [], onAlternarCamada, estadoPontos = "ocioso",
    onRecarregarPontos, pontoDestacado = null, obraAtiva = null, onAbrirPonto,
    nivel = "obra", niveisGeo, dicasNivel, caixaNivel, onEntrarNivel,
  } = props;
  const comMateriais = onMudarVista !== undefined;
  const containerRef = useRef<HTMLDivElement>(null);
  const rodapeRef = useRef<HTMLDivElement>(null);
  const larga = useTelaLarga();
  const mapRef = useRef<maplibregl.Map | null>(null);
  const atual = useRef({
    obras, pontos, vista, comMateriais, onDestacar, mostradaId: null as string | null, pontoId: null as string | null,
    nivel, niveisGeo, dicasNivel, onEntrarNivel,
  });
  const jaEnquadrou = useRef(false);
  const ultimoEnquadramento = useRef<string | null>(null);
  const aoCarregarEstilo = useRef<(() => void) | null>(null);
  const ultimoEnquadramentoPontos = useRef<string | null>(null);
  const [pronto, setPronto] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [fixada, setFixada] = useState<string | null>(null);
  const [pontoHover, setPontoHover] = useState<string | null>(null);
  const [pontoFixado, setPontoFixado] = useState<string | null>(null);
  const [basemap, setBasemap] = useState<BasemapId>("ruas");
  const [dica, setDica] = useState<{ texto: string; x: number; y: number } | null>(null);

  const emObras = vista === "obras";
  const mostrada = emObras && ehNivelObra(nivel) ? (obras.find((o) => o.id === (fixada ?? destacada)) ?? null) : null;
  const pontoMostrado = emObras ? null : (pontos.find((p) => p.id === (pontoFixado ?? pontoDestacado ?? pontoHover)) ?? null);
  atual.current = {
    obras, pontos, vista, comMateriais, onDestacar, mostradaId: mostrada?.id ?? null, pontoId: pontoMostrado?.id ?? null,
    nivel, niveisGeo, dicasNivel, onEntrarNivel,
  };
  const traco = useMemo(() => (emObras && ehNivelObra(nivel) ? estilosPresentes(obras) : []), [emObras, nivel, obras]);

  useEffect(() => {
    if (fixada && !obras.some((o) => o.id === fixada)) setFixada(null);
  }, [obras, fixada]);
  useEffect(() => {
    if (pontoFixado && !pontos.some((p) => p.id === pontoFixado)) setPontoFixado(null);
  }, [pontos, pontoFixado]);

  /** Recria fontes e camadas (load e troca de basemap) e reaplica a vista. */
  function montarCamadas(map: maplibregl.Map) {
    const a = atual.current;
    adicionarCamadasObras(map, obrasParaGeoJson(a.obras), a.mostradaId);
    if (a.niveisGeo) adicionarCamadasNiveis(map, a.niveisGeo);
    if (a.comMateriais) adicionarCamadaPontos(map, pontosParaGeoJson(a.pontos), a.pontoId);
    aplicarVista(map, a.vista);
    if (a.niveisGeo) aplicarNivel(map, a.nivel, a.vista);
  }

  useEffect(() => {
    if (!containerRef.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: maptilerStyleUrl("streets-v2") ?? (FALLBACK_STYLE as never),
        center: [-46.6, -23.5],
        zoom: 5,
      });
    } catch {
      setFalhou(true);
      return;
    }
    mapRef.current = map;
    let carregado = false;
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    // Erro de tile/sprite/glifo antes do load é recuperável; só conta como falha o estilo
    // que nem chegou a ser lido (getStyle() indefinido enquanto o JSON não carregou).
    map.on("error", (e) => {
      const { sourceId, tile } = e as unknown as { sourceId?: string; tile?: unknown };
      if (carregado || sourceId || tile) return;
      if (!(map.getStyle() as unknown)) setFalhou(true);
    });
    map.on("load", () => {
      carregado = true;
      montarCamadas(map);
      setPronto(true);
    });
    const cursor = (v: string) => { map.getCanvas().style.cursor = v; };
    for (const camada of CAMADAS_OBRA_CLICAVEIS) {
      map.on("mousemove", camada, (e) => {
        if (atual.current.vista !== "obras") return;
        cursor("pointer");
        atual.current.onDestacar(idDe(e, "obraId"));
      });
      map.on("mouseleave", camada, () => {
        if (atual.current.vista !== "obras") return;
        cursor("");
        atual.current.onDestacar(null);
      });
    }
    map.on("mousemove", CAMADA_PONTOS_CLICAVEL, (e) => {
      if (atual.current.vista !== "materiais") return;
      cursor("pointer");
      setPontoHover(idDe(e, "pontoId"));
    });
    map.on("mouseleave", CAMADA_PONTOS_CLICAVEL, () => {
      cursor("");
      setPontoHover(null);
    });
    map.on("mousemove", CAMADA_NIVEL_TOQUE, (e) => {
      const f = (e as unknown as { features?: { properties?: Record<string, unknown> | null }[] }).features?.[0]?.properties;
      const ponto = (e as unknown as { point?: { x: number; y: number } }).point;
      const a = atual.current;
      const chave = a.nivel === "th" ? f?.thId : `${f?.projetoId}|${f?.loteChave}`;
      const texto = typeof chave === "string" ? a.dicasNivel?.[chave] : undefined;
      cursor("pointer");
      setDica(texto && ponto ? { texto, x: ponto.x, y: ponto.y } : null);
    });
    map.on("mouseleave", CAMADA_NIVEL_TOQUE, () => {
      cursor("");
      setDica(null);
    });
    // Um único handler de clique: fixa o que está sob o cursor na vista atual ou limpa no vazio.
    map.on("click", (e) => {
      if (!map.getLayer("obras-linha")) return;
      const a = atual.current;
      if (!ehNivelObra(a.nivel) && a.vista === "obras" && a.onEntrarNivel && map.getLayer(CAMADA_NIVEL_TOQUE)) {
        const p = map.queryRenderedFeatures(e.point, { layers: [CAMADA_NIVEL_TOQUE] })[0]?.properties;
        if (p && typeof p.thId === "string") {
          a.onEntrarNivel({ projetoId: String(p.projetoId), loteChave: String(p.loteChave), thId: p.thId });
          return;
        }
      }
      if (atual.current.vista === "materiais") {
        if (!map.getLayer(CAMADA_PONTOS_CLICAVEL)) return;
        setPontoFixado(idDe({ features: map.queryRenderedFeatures(e.point, { layers: [CAMADA_PONTOS_CLICAVEL] }) }, "pontoId"));
        return;
      }
      setFixada(idDe({ features: map.queryRenderedFeatures(e.point, { layers: CAMADAS_OBRA_CLICAVEIS }) }, "obraId"));
    });
    return () => {
      map.remove();
      mapRef.current = null;
      setPronto(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mapa criado uma vez; o resto lê `atual`.
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pronto) return;
    (map.getSource("obras") as maplibregl.GeoJSONSource | undefined)?.setData(obrasParaGeoJson(obras));
  }, [obras, pronto]);

  // Câmera: caixa do nível (ou, sem níveis, a das obras). A 1ª vez é sem animação.
  const caixa = caixaNivel === undefined ? enquadramento(obras) : caixaNivel;
  const chaveCaixa = caixa ? JSON.stringify(caixa) : "";
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pronto) return;
    if (chaveCaixa === ultimoEnquadramento.current) return;
    ultimoEnquadramento.current = chaveCaixa;
    if (caixa && (caixaNivel !== undefined || vista === "obras")) {
      // T-282: a folga de baixo é a altura medida do rodapé (legenda + pílula), já com a legenda do novo nível montada.
      const folga = vista === "obras"
        ? folgaBase(rodapeRef.current?.offsetHeight ?? 0, containerRef.current?.clientHeight ?? 0)
        : PADDING_BASE_PX;
      enquadrar(map, caixa, jaEnquadrou.current, folga);
      jaEnquadrou.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trocar de vista não reenquadra.
  }, [chaveCaixa, pronto]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pronto || !niveisGeo) return;
    (map.getSource("niveis") as maplibregl.GeoJSONSource | undefined)?.setData(niveisGeo);
  }, [niveisGeo, pronto]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && pronto && niveisGeo) aplicarNivel(map, nivel, vista);
    if (ehNivelObra(nivel) || vista !== "obras") setDica(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `niveisGeo` só decide se há camadas.
  }, [nivel, vista, pronto]);

  const chavePontos = pontos.map((p) => p.id).join(",");
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pronto || !comMateriais) return;
    (map.getSource("pontos") as maplibregl.GeoJSONSource | undefined)?.setData(pontosParaGeoJson(pontos));
    if (vista !== "materiais" || chavePontos === ultimoEnquadramentoPontos.current) return;
    ultimoEnquadramentoPontos.current = chavePontos;
    enquadrar(map, enquadramentoPontos(pontos));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reenquadra só quando o conjunto de pontos muda.
  }, [chavePontos, pronto]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && pronto) aplicarVista(map, vista);
  }, [vista, pronto]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pronto) return;
    const id = mostrada?.id ?? null;
    map.setFilter("obras-destaque-linha", filtroDestaque(id, EH_LINHA));
    map.setFilter("obras-destaque-ponto", filtroDestaque(id, EH_MARCADOR));
    if (comMateriais) map.setFilter("pontos-destaque", filtroPontoDestaque(pontoMostrado?.id ?? null));
  }, [mostrada?.id, pontoMostrado?.id, pronto, comMateriais]);

  function trocarBasemap(id: BasemapId) {
    const map = mapRef.current;
    if (id === basemap) return;
    const url = maptilerStyleUrl(id === "ruas" ? "streets-v2" : "hybrid");
    setBasemap(id);
    if (!map || !url) return;
    setPronto(false);
    // diff:false — o diff descartaria fontes/camadas sem disparar style.load; imagens também somem.
    map.setStyle(url, { diff: false });
    // Troca rápida antes do 1º load: só o último estilo monta as camadas (senão addSource duplica).
    if (aoCarregarEstilo.current) map.off("style.load", aoCarregarEstilo.current);
    const aoCarregar = () => {
      aoCarregarEstilo.current = null;
      montarCamadas(map);
      setPronto(true);
    };
    aoCarregarEstilo.current = aoCarregar;
    map.once("style.load", aoCarregar);
  }

  const temChave = maptilerStyleUrl("hybrid") !== null;
  /** Mouse saiu do mapa (inclusive por cima de um furo): apaga o hover; o que está fixado fica (D1). */
  function limparHover() {
    atual.current.onDestacar(null);
    setPontoHover(null);
    setDica(null);
  }

  return (
    <div className="relative h-full min-h-[360px]" data-testid="escolha-obra-mapa" onMouseLeave={limparHover}>
      {falhou ? (
        <p role="status" className="flex h-full items-center justify-center rounded-card border border-data bg-parchment px-4 text-center text-app-label text-lichen">
          Mapa indisponível neste navegador. Use a lista ao lado.
        </p>
      ) : (
        <div ref={containerRef} className="rounded-card border border-data overflow-hidden" style={{ position: "absolute", inset: 0 }} />
      )}

      {mostrada && (
        <BalaoObra obra={mostrada} fixada={fixada !== null} entrando={entrando} onEntrar={onEntrar} onFechar={() => setFixada(null)} />
      )}
      {dica && (
        <div role="tooltip" style={{ left: dica.x + 12, top: dica.y + 12 }}
          className="pointer-events-none absolute z-10 max-w-[260px] rounded-input bg-forest-ink px-2.5 py-1.5 text-app-label text-parchment shadow-sm">
          {dica.texto}
        </div>
      )}
      {pontoMostrado && (
        <BalaoPonto ponto={pontoMostrado} acao={acaoAbrir(pontoMostrado, obraAtiva)} fixado={pontoFixado !== null}
          onAbrir={(a) => onAbrirPonto?.(a)} onFechar={() => setPontoFixado(null)} onVerObras={() => onMudarVista?.("obras")} />
      )}

      {comMateriais && onAlternarCamada && (
        <ControleVista vista={vista} onMudarVista={onMudarVista} contagem={contagemCamadas} camadasAtivas={camadasAtivas}
          onAlternarCamada={onAlternarCamada} estado={estadoPontos} onRecarregar={onRecarregarPontos} />
      )}

      {/* Rodapé do mapa: mapa de fundo acima da legenda, numa pilha só (a legenda cresce e não cobre os botões). */}
      <div ref={rodapeRef} className="pointer-events-none absolute bottom-3 left-3 right-3 z-10 flex flex-col items-end gap-2">
        {temChave && !falhou && (
          <SegmentoDeslizante<BasemapId> rotulo="Mapa de fundo" semantica="alternar" compacto opcoes={OPCOES_BASEMAP}
            valor={basemap} onChange={trocarBasemap} />
        )}

        {emObras && (
          <LegendaMapa contagem={contagem} situacoesAtivas={situacoesAtivas} onAlternarSituacao={onAlternarSituacao}
            tipos={tipos} tiposAtivos={tiposAtivos} onAlternarTipo={onAlternarTipo} traco={traco} recolhida={!larga} />
        )}
      </div>
    </div>
  );
}
