/**
 * Fontes e camadas maplibre da home de obras (T-207/T-212). Toda recriação de camada
 * (load e troca de basemap) passa por aqui, para os ícones serem registrados de novo.
 */
import type { maplibregl } from "@/lib/maplibre";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import type { CamadaId, Vista } from "@/lib/domain/obra/pontos";
import { exprPorZoom } from "@/lib/domain/obra/escala";
import { enquadramento, type ObraEscolha } from "@/lib/domain/obra/escolha";
import { enquadramentoLinhas, type Enquadramento, type NomeNivel } from "@/lib/domain/obra/hierarquia";
import { COR_SITUACAO, registrarIcones } from "./mapa_icones";

const COR_EXPR = [
  "match", ["get", "situacao"],
  "ativo", COR_SITUACAO.ativo, "pausado", COR_SITUACAO.pausado, COR_SITUACAO.encerrado,
] as never;
/** T-216: marcador e halo diminuem ao aproximar (§Home-Obras §16.3). */
const TAMANHO_ICONE = exprPorZoom(1) as never;
const RAIO_HALO = exprPorZoom(20) as never;
export const EH_LINHA = ["==", ["geometry-type"], "LineString"] as never;
export const EH_MARCADOR = ["==", ["get", "marcador"], true] as never;
export const CAMADAS_OBRA_CLICAVEIS = ["obras-linha", "obras-linha-tracejada", "obras-marcador"];
const NAO_TRACEJADA = ["!=", ["get", "tracejada"], true] as never;
const TRACEJADA = ["==", ["get", "tracejada"], true] as never;
/** T-281 (desenho §5.6c): deslocamento em pixels do traçado, proporcional ao fator `lado` da feature. */
export const EXPR_DESLOCAMENTO = [
  "interpolate", ["linear"], ["zoom"],
  8, ["*", ["get", "lado"], 3], 12, ["*", ["get", "lado"], 6], 16, ["*", ["get", "lado"], 10],
] as never;
/** T-282 (DECISÃO-134): acesso com localização provisória fica mais claro; nada é bloqueado. */
export const OPACIDADE_PROVISORIA = 0.45;
/** Opacidade `base` (1 ou 0.25 da vista) vezes `OPACIDADE_PROVISORIA` quando a feature tem `provisoria: true`. */
export const opacidadeObras = (base: number) =>
  ["*", base, ["case", ["==", ["get", "provisoria"], true], OPACIDADE_PROVISORIA, 1]] as never;
/** Nível "pacote" desenha como o de obra: acessos do pacote sobre a base cinza do trecho. */
export const ehNivelObra = (nivel: NomeNivel) => nivel === "obra" || nivel === "pacote";
const LARGURA_DESTAQUE = ["+", ["get", "largura"], 4] as never;

/** Duração (`duration-panel`, 220 ms) de transições e câmera; 0 com movimento reduzido. */
export function duracaoCamera(): number {
  const reduzido = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  return reduzido ? 0 : 220;
}
function transicao() {
  return { duration: duracaoCamera(), delay: 0 };
}

export const filtroDestaque = (id: string | null, base: never) =>
  ["all", base, ["==", ["get", "obraId"], id ?? ""]] as never;

export function adicionarCamadasObras(map: maplibregl.Map, geojson: GeoJSON.FeatureCollection, destaqueId: string | null) {
  registrarIcones(map);
  map.addSource("obras", { type: "geojson", data: geojson });
  map.addLayer({ id: "obras-linha", type: "line", source: "obras", filter: ["all", EH_LINHA, NAO_TRACEJADA] as never,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": ["get", "largura"] as never, "line-offset": EXPR_DESLOCAMENTO, "line-color": COR_EXPR,
      "line-opacity": opacidadeObras(1), "line-opacity-transition": transicao() } });
  // Camada à parte: não depende de `line-dasharray` orientado por dados.
  map.addLayer({ id: "obras-linha-tracejada", type: "line", source: "obras", filter: ["all", EH_LINHA, TRACEJADA] as never,
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: { "line-width": ["get", "largura"] as never, "line-offset": EXPR_DESLOCAMENTO, "line-color": COR_EXPR,
      "line-dasharray": [2, 1.5], "line-opacity": opacidadeObras(1), "line-opacity-transition": transicao() } });
  map.addLayer({ id: "obras-marcador", type: "symbol", source: "obras", filter: EH_MARCADOR,
    layout: {
      "icon-image": ["concat", "t212-", ["get", "icone"], "-", ["get", "situacao"]] as never,
      "icon-size": TAMANHO_ICONE, "icon-allow-overlap": true, "icon-ignore-placement": true,
    },
    paint: { "icon-opacity": opacidadeObras(1), "icon-opacity-transition": transicao() } });
  map.addLayer({ id: "obras-destaque-linha", type: "line", source: "obras", filter: filtroDestaque(destaqueId, EH_LINHA),
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": LARGURA_DESTAQUE, "line-offset": EXPR_DESLOCAMENTO, "line-color": CHART_COLORS.forestInk, "line-opacity": 0.45 } }, "obras-linha");
  map.addLayer({ id: "obras-destaque-ponto", type: "circle", source: "obras", filter: filtroDestaque(destaqueId, EH_MARCADOR),
    paint: { "circle-radius": RAIO_HALO, "circle-color": CHART_COLORS.forestInk, "circle-opacity": 0.3 } }, "obras-marcador");
}

export const CAMADA_PONTOS_CLICAVEL = "pontos-marcador";
export const filtroPontoDestaque = (id: string | null) => ["==", ["get", "pontoId"], id ?? ""] as never;

export function adicionarCamadaPontos(map: maplibregl.Map, geojson: GeoJSON.FeatureCollection, destaqueId: string | null) {
  registrarIcones(map);
  map.addSource("pontos", { type: "geojson", data: geojson });
  map.addLayer({ id: CAMADA_PONTOS_CLICAVEL, type: "symbol", source: "pontos",
    layout: {
      "icon-image": ["concat", "t212-", ["get", "icone"], "-", ["get", "camada"]] as never,
      "icon-size": TAMANHO_ICONE, "icon-allow-overlap": false, "icon-padding": 1,
    },
    paint: { "icon-opacity": 0, "icon-opacity-transition": transicao() } });
  map.addLayer({ id: "pontos-destaque", type: "circle", source: "pontos", filter: filtroPontoDestaque(destaqueId),
    paint: { "circle-radius": RAIO_HALO, "circle-color": CHART_COLORS.forestInk, "circle-opacity": 0.3 } }, CAMADA_PONTOS_CLICAVEL);
}

/** Materiais: obras a 25 %, pontos a 100 %; obras: o contrário (pontos somem). */
export function aplicarVista(map: maplibregl.Map, vista: Vista) {
  const obras = opacidadeObras(vista === "obras" ? 1 : 0.25);
  if (map.getLayer("obras-linha")) map.setPaintProperty("obras-linha", "line-opacity", obras);
  if (map.getLayer("obras-linha-tracejada")) map.setPaintProperty("obras-linha-tracejada", "line-opacity", obras);
  if (map.getLayer("obras-marcador")) map.setPaintProperty("obras-marcador", "icon-opacity", obras);
  if (map.getLayer(CAMADA_PONTOS_CLICAVEL)) map.setPaintProperty(CAMADA_PONTOS_CLICAVEL, "icon-opacity", vista === "materiais" ? 1 : 0);
}

export const FALLBACK_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: "fundo", type: "background" as const, paint: { "background-color": CHART_COLORS.mapFundoFallback } }],
};
export const ZERO_CAMADAS: Record<CamadaId, number> = { furos: 0, jazidas: 0, pedreiras: 0, usinas: 0 };

type Evento = { features?: { properties?: Record<string, unknown> | null }[] };
export const idDe = (e: Evento, prop: "obraId" | "pontoId"): string | null => {
  const id = e.features?.[0]?.properties?.[prop];
  return typeof id === "string" ? id : null;
};
/** `animar` = troca de nível (T-281): usa a duração do painel; o primeiro enquadramento é sem animação. */
export const PADDING_LATERAL_PX = 60;
/** Folga em cima para a chave Obras/Materiais (44 px + margem). */
export const PADDING_TOPO_PX = 76;
export const PADDING_BASE_PX = 60;
/** T-282: respiro entre o topo do rodapé do mapa (legenda + pílula) e a ponta da linha. */
export const FOLGA_EXTRA_RODAPE_PX = 24;
/** T-282: altura mínima que sobra para a linha entre o topo do mapa e o rodapé. */
export const MARGEM_UTIL_MIN_PX = 80;
/**
 * Folga de baixo da câmera = altura medida do rodapé do mapa + respiro, entre `PADDING_BASE_PX`
 * e o que sobra do mapa depois da folga do topo e da margem útil (T-282: a constante de 150 px
 * não cobria os ~215 px do rodapé no celular). Se o mapa for baixo demais, vale o mínimo.
 */
export function folgaBase(alturaRodape: number, alturaMapa: number): number {
  const maximo = alturaMapa - PADDING_TOPO_PX - MARGEM_UTIL_MIN_PX;
  return Math.max(PADDING_BASE_PX, Math.min(alturaRodape + FOLGA_EXTRA_RODAPE_PX, maximo));
}
/** `folga` = padding de baixo; com a legenda no rodapé, passe `folgaBase(...)` para as pontas não ficarem sob ela. */
export const enquadrar = (map: maplibregl.Map, caixa: [[number, number], [number, number]] | null, animar = false, folga = PADDING_BASE_PX) => {
  if (!caixa) return;
  const padding = {
    top: PADDING_TOPO_PX, bottom: folga,
    left: PADDING_LATERAL_PX, right: PADDING_LATERAL_PX,
  };
  map.fitBounds(caixa, { padding, maxZoom: 13, duration: animar ? duracaoCamera() : 0 });
};

// ---------- níveis: concessão → lote → TH (T-281, desenho §5.4) ----------

export const CAMADA_NIVEL_TOQUE = "niveis-toque";
const CAMADAS_OBRA = ["obras-linha", "obras-linha-tracejada", "obras-marcador", "obras-destaque-linha", "obras-destaque-ponto"];
const CAMADAS_NIVEL = ["niveis-linha", CAMADA_NIVEL_TOQUE, "niveis-rotulo"];
const NAO_BASE = ["!=", ["get", "base"], true] as never;
const LARGURA_TOQUE_PX = { fino: 44, mouse: 24 } as const;

/** Linhas dos trechos homogêneos: contorno colorido, camada larga e invisível para clique/hover, rótulo (só com glifos). */
export function adicionarCamadasNiveis(map: maplibregl.Map, geojson: GeoJSON.FeatureCollection) {
  map.addSource("niveis", { type: "geojson", data: geojson });
  map.addLayer({ id: "niveis-base", type: "line", source: "niveis", filter: ["==", ["get", "base"], true] as never,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": 10, "line-color": ["get", "cor"] as never, "line-opacity": 0.25 } }, "obras-linha");
  map.addLayer({ id: "niveis-linha", type: "line", source: "niveis", filter: NAO_BASE,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": 6, "line-color": ["get", "cor"] as never, "line-opacity": ["case", ["get", "esmaecido"], 0.3, 1] as never } }, "obras-linha");
  const fino = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  map.addLayer({ id: CAMADA_NIVEL_TOQUE, type: "line", source: "niveis",
    filter: ["all", NAO_BASE, ["!=", ["get", "esmaecido"], true]] as never,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": fino ? LARGURA_TOQUE_PX.fino : LARGURA_TOQUE_PX.mouse, "line-color": CHART_COLORS.forestInk, "line-opacity": 0 } }, "obras-linha");
  // O estilo de reserva não tem glifos: sem eles o rótulo derrubaria o estilo; a lista leva os nomes.
  if ((map.getStyle() as { glyphs?: string } | undefined)?.glyphs) {
    map.addLayer({ id: "niveis-rotulo", type: "symbol", source: "niveis", filter: NAO_BASE,
      layout: { "symbol-placement": "line", "text-field": ["get", "thCodigo"] as never, "text-size": 12, "text-font": ["Noto Sans Regular"] },
      paint: { "text-color": CHART_COLORS.forestInk, "text-halo-color": CHART_COLORS.parchment, "text-halo-width": 1.5 } });
  }
}

const visivel = (v: boolean) => (v ? "visible" : "none");

/** Obras só no nível de obra; linhas dos níveis só acima dele e só na vista de obras (em materiais o nível só enquadra). */
export function aplicarNivel(map: maplibregl.Map, nivel: NomeNivel, vista: Vista) {
  const noObra = ehNivelObra(nivel);
  for (const id of CAMADAS_OBRA) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visivel(noObra));
  const emObras = vista === "obras";
  for (const id of CAMADAS_NIVEL) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visivel(!noObra && emObras));
  if (map.getLayer("niveis-base")) map.setLayoutProperty("niveis-base", "visibility", visivel(noObra && emObras));
}

/** Caixa do nível: linhas não esmaecidas; no nível de obra, unida à das obras mostradas; sem linhas, a das obras. */
export function caixaDoNivel(
  geo: GeoJSON.FeatureCollection, nivel: NomeNivel, obras: readonly ObraEscolha[],
): Enquadramento | null {
  const linhas = geo.features
    .filter((f) => !f.properties?.esmaecido && f.geometry.type === "MultiLineString")
    .map((f) => f.geometry as GeoJSON.MultiLineString);
  const dasObras = enquadramento(obras);
  // Sem linhas de nível (estilo degradado, obra fora de TH) cai na caixa das obras.
  return enquadramentoLinhas(linhas, ehNivelObra(nivel) ? dasObras : null) ?? dasObras;
}
