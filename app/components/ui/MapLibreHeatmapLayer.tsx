"use client";

import { useEffect, useMemo, useRef } from "react";
import { maplibregl } from "@/lib/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { maptilerStyleUrl } from "@/lib/maptiler";

/**
 * MapLibreHeatmapLayer (T-28)
 *
 * Wrap reusável de `map.addLayer({ type: 'heatmap' })` para exibir um mapa
 * de calor a partir de `GeoJSON.FeatureCollection<Point>`.
 *
 * Padrão espelhado em `rap/PilhaMapPanel.tsx` (markers-only) — estende com
 * layer `heatmap` nativa do MapLibre GL v5.24+ (`map.addLayer({ type:
 * 'heatmap', paint: { 'heatmap-weight': ..., 'heatmap-color': ... } })`).
 *
 * Props principais:
 * - `data` — FeatureCollection<Point>; cada feature deve ter
 * `properties[weightProperty]` como número.
 * - `weightProperty='value'` — nome da propriedade usada como peso.
 * - `weightDomain` — par [min, max] para interpolação linear do peso.
 * Default: computa min/max do dataset client-side no init.
 * - `colors` — rampa de cores (array de stops interpolados). Default:
 * intensidade de um único matiz da camada de dado (chart.forest,
 * transparente → opaco) — não mais o degradê de 4 verdes do tema antigo.
 *
 * Fallback sem NEXT_PUBLIC_MAPTILER_KEY: overlay com instruções (mesmo
 * comportamento do PilhaMapPanel).
 *
 * Observações sobre testes: WebGL não roda em JSDOM. Testes são smoke-only
 * (vi.mock("maplibre-gl")). Helpers exportados (`computeWeightDomain`,
 * `FOREST_INTENSITY_RAMP`) são testados isoladamente.
 */

/**
 * Rampa de intensidade (escala "quanto mais espesso, mais escuro").
 *
 * Sequencial de UM matiz só (chart.forest) — o correto pra magnitude, ao
 * contrário de uma rampa categórica multicor (que é pra distinguir grupos,
 * não medir intensidade). T-89: substitui os 4 verdes hardcoded do tema antigo.
 */
export const FOREST_INTENSITY_RAMP: [number, string][] = [
[0, "rgba(42, 78, 28, 0)"], // chart.forest transparente
[0.33, "rgba(42, 78, 28, 0.4)"],
[0.66, "rgba(42, 78, 28, 0.7)"],
[0.85, "rgba(42, 78, 28, 0.88)"],
[1, CHART_COLORS.chartForest],
];

const SOURCE_ID = "pavicycle-heatmap-source";
const LAYER_ID = "pavicycle-heatmap-layer";

/**
 * Computa [min, max] do `weightProperty` no dataset.
 *
 * Usado quando caller não passa `weightDomain`. Retorna [0, 1] para
 * dataset vazio (caso degenerado — o map nem inicializa).
 */
export function computeWeightDomain(
data: GeoJSON.FeatureCollection<GeoJSON.Point>,
weightProperty: string
): [number, number] {
let min = Number.POSITIVE_INFINITY;
let max = Number.NEGATIVE_INFINITY;
for (const f of data.features) {
const w = Number(f.properties?.[weightProperty]);
if (Number.isFinite(w)) {
if (w < min) min = w;
if (w > max) max = w;
}
}
if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
if (min === max) return [min, min + 1];
return [min, max];
}

/**
 * Monta a expressão `heatmap-weight` interpola linear entre 0 e 1 baseado
 * no domínio [min, max].
 *
 * MapLibre interpreta `heatmap-weight` como intensidade do ponto (0 a N).
 * Normalizamos para [0, 1] para a rampa `heatmap-color` funcionar 0..1.
 */
export function buildWeightExpression(
weightProperty: string,
domain: [number, number]
): maplibregl.ExpressionSpecification {
const [min, max] = domain;
return [
"interpolate",
["linear"],
["get", weightProperty],
min,
0,
max,
1,
];
}

export interface MapLibreHeatmapLayerProps {
data: GeoJSON.FeatureCollection<GeoJSON.Point>;
/** Nome da propriedade no GeoJSON usada como peso. Default: 'value'. */
weightProperty?: string;
/** Domínio [min, max] para interpolação do peso. Default: computado. */
weightDomain?: [number, number];
/** Rampa de cores (array de stops [stop, hex/rgba]). Default: FOREST_INTENSITY_RAMP. */
colors?: [number, string][];
/** Altura do container. Default: 480px. */
height?: number;
/** Centro inicial [lng, lat]. Default: [-46.6, -23.5] (SP). */
center?: [number, number];
/** Zoom inicial. Default: 8. */
zoom?: number;
/** Legend items (label + cor). Default: legenda verde. */
legendItems?: { color: string; label: string }[];
}

export function MapLibreHeatmapLayer({
data,
weightProperty = "value",
weightDomain,
colors = FOREST_INTENSITY_RAMP,
height = 480,
center = [-46.6, -23.5],
zoom = 8,
legendItems,
}: MapLibreHeatmapLayerProps) {
// T-149: resolvido na chamada — window.__MAPTILER_KEY__ (prod) ou process.env (dev/test/SSR).
const STYLE_URL = useMemo(() => maptilerStyleUrl("streets-v2"), []);
const containerRef = useRef<HTMLDivElement>(null);
const mapRef = useRef<maplibregl.Map | null>(null);
const sourceAddedRef = useRef(false);

// Init map + source + layer (once)
useEffect(() => {
if (!containerRef.current) return;
if (!STYLE_URL) return; // fallback UI é renderizada fora do useEffect
if (mapRef.current) return; // já inicializado

const map = new maplibregl.Map({
container: containerRef.current,
style: STYLE_URL,
center,
zoom,
});
mapRef.current = map;

map.on("load", () => {
map.addSource(SOURCE_ID, {
type: "geojson",
data,
});
sourceAddedRef.current = true;

const domain =
weightDomain ?? computeWeightDomain(data, weightProperty);

map.addLayer({
id: LAYER_ID,
type: "heatmap",
source: SOURCE_ID,
paint: {
"heatmap-weight": buildWeightExpression(weightProperty, domain),
"heatmap-intensity": [
"interpolate",
["linear"],
["zoom"],
0,
1,
9,
3,
],
"heatmap-color": buildColorExpression(colors),
"heatmap-radius": [
"interpolate",
["linear"],
["zoom"],
0,
8,
9,
32,
],
"heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.8, 12, 0.6],
},
});
});

return () => {
map.remove();
mapRef.current = null;
sourceAddedRef.current = false;
};
// eslint-disable-next-line react-hooks/exhaustive-deps
}, []);

// Atualiza dados do source quando `data` muda (filtros, etc.)
useEffect(() => {
const map = mapRef.current;
if (!map || !sourceAddedRef.current) return;
const source = map.getSource(SOURCE_ID) as
| maplibregl.GeoJSONSource
| undefined;
source?.setData(data);
}, [data]);

// Sem key → fallback com instruções
if (!STYLE_URL) {
return (
<div
className="flex flex-col items-center justify-center bg-parchment border border-subtle rounded-md px-4 text-center"
style={{ height }}
data-testid="heatmap-map-fallback"
>
<div className="text-app-body font-bold text-forest-ink mb-1">
Mapa indisponível
</div>
<p className="text-app-label text-lichen max-w-xs">
Defina <code className="font-mono">NEXT_PUBLIC_MAPTILER_KEY</code> no{" "}
<code className="font-mono">.env.local</code> para habilitar o mapa
de calor. Chave gratuita em{" "}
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

// Mesma rampa de intensidade da heatmap-color, 4 pontos de leitura.
const legend =
legendItems ?? [
{ color: "rgba(42, 78, 28, 0.4)", label: "Menor espessura" },
{ color: "rgba(42, 78, 28, 0.7)", label: "Média" },
{ color: "rgba(42, 78, 28, 0.88)", label: "Alta" },
{ color: CHART_COLORS.chartForest, label: "Maior" },
];

return (
<div className="relative" style={{ height }} data-testid="heatmap-map-wrap">
{/* position inline, não via classe: o CSS do maplibregl carrega depois do
    Tailwind e colapsaria o container (PR #44/#45, mesma causa). */}
<div
ref={containerRef}
className="rounded-md border border-subtle overflow-hidden"
style={{ position: "absolute", inset: 0 }}
data-testid="heatmap-map"
/>
<div className="absolute top-2 left-2 bg-white/95 backdrop-blur-sm rounded-md border border-subtle elev-lattice px-2.5 py-2 z-10">
<div className="text-label-sm uppercase tracking-[0.06em] font-semibold text-lichen mb-1.5">
Espessura
</div>
<div className="flex flex-col gap-1">
{legend.map((item) => (
<div
key={item.label}
className="flex items-center gap-1.5"
data-testid="heatmap-legend-item"
>
<span
className="inline-block w-2.5 h-2.5 rounded-full border border-white shadow-xs"
style={{ backgroundColor: item.color }}
aria-hidden
/>
<span className="text-app-label text-forest-ink">{item.label}</span>
</div>
))}
</div>
</div>
</div>
);
}

/**
 * Monta `heatmap-color` expression a partir de uma rampa [stop, cor].
 *
 * O stop 0 precisa de cor com alpha 0 (transparente) — sem isso, áreas sem
 * dados pintam como a primeira cor da rampa.
 */
export function buildColorExpression(
ramp: [number, string][]
): maplibregl.ExpressionSpecification {
return ["interpolate", ["linear"], ["heatmap-density"], ...ramp.flat()];
}
