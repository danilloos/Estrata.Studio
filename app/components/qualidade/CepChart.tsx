"use client";

import { useState } from "react";
import {
ComposedChart,
Line,
XAxis,
YAxis,
CartesianGrid,
Tooltip,
ResponsiveContainer,
ReferenceLine,
ReferenceArea,
Legend,
} from "recharts";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { CepSeriesData } from "@/lib/cep/series";
import type { ParametroFPChave } from "@/lib/domain/ciclo_vida_pavimento/parametros_fp";
import { CHART_COLORS, ordemDeclarada } from "@/lib/theme/chart-colors";

/**
 * CepChart (T-41) — carta de controle Shewhart (individuals chart).
 *
 * Renderiza um gráfico de linha da série temporal de medições, com:
 * - Linha central (μ = média do processo)
 * - Limites de controle UCL/LCL (μ ± 3σ, tracejados)
 * - Zona de especificação (ReferenceArea LSE→LIE, verde claro)
 * - Pontos fora de controle (WE Rule 1) marcados em vermelho
 *
 * **Seletor de parâmetro:** SegmentedControl troca entre parâmetros ativos
 * Wave 1 (grau_compactacao, teor_betume). A troca dispara uma nova busca
 * server-side via callback `onParametroChange` (o pai refaz a query).
 *
 * Client component: Recharts exige dimensões do DOM (ResponsiveContainer).
 * Dados vêm via props do server component pai — sem fetch client-side.
 *
 * Referência: Manual AIAG SPC.
 */

/** Texto do tooltip. No recharts 3 o valor pode chegar `undefined` (ou não numérico): não quebra o gráfico. */
export const formatarValorTooltip = (v?: unknown) =>
typeof v === "number" ? v.toFixed(3).replace(".", ",") : "";

export interface CepChartProps {
/** Dados da série do parâmetro ativo (null quando <2 pontos). */
data: CepSeriesData | null;
/** Parâmetro atualmente selecionado. */
parametroAtivo: ParametroFPChave;
/** Opções de parâmetro disponíveis (ativas Wave 1). */
parametros: { chave: ParametroFPChave; label: string }[];
/** Callback quando o usuário troca de parâmetro (pai refaz query). */
onParametroChange: (chave: ParametroFPChave) => void;
}

export function CepChart({
data,
parametroAtivo,
parametros,
onParametroChange,
}: CepChartProps) {
return (
<div
className="bg-paper border border-subtle rounded-lg p-5"
data-testid="cep-chart-section"
>
<div className="flex items-center justify-between gap-4 flex-wrap mb-4">
<div>
<h2 className="font-sans font-bold text-forest-ink text-sm">
Controle estatístico de processo
</h2>
<p className="text-app-body text-lichen mt-0.5">
Carta Shewhart (individuals) — pontos além de ±3σ marcados como fora
de controle
</p>
</div>
{parametros.length > 1 && (
<SegmentedControl
options={parametros.map((p) => ({ value: p.chave, label: p.label }))}
value={parametroAtivo}
onChange={(v) => onParametroChange(v)}
ariaLabel="Selecionar parâmetro CEP"
/>
)}
</div>

{data ? <ChartBody data={data} /> : <EmptyState />}
</div>
);
}

// ----------------------------------------------------------------------------

function ChartBody({ data }: { data: CepSeriesData }) {
const chartData = data.pontos.map((p) => ({
indice: p.indice + 1, // 1-based para exibição
data: p.data.slice(0, 10), // YYYY-MM-DD
valor: p.valor,
foraControle: p.foraControle,
}));

return (
<div data-testid="cep-chart-body">
{/* Resumo estatístico */}
<div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-app-body">
<Stat label="Média (μ)" value={data.media.toFixed(3).replace(".", ",")} />
<Stat label="Desvio (σ)" value={data.desvio.toFixed(3).replace(".", ",")} />
<Stat label="UCL (μ+3σ)" value={data.ucl.toFixed(3).replace(".", ",")} />
<Stat label="LCL (μ−3σ)" value={data.lcl.toFixed(3).replace(".", ",")} />
</div>

<div className="h-72 w-full" data-testid="cep-chart-canvas">
<ResponsiveContainer width="100%" height="100%">
<ComposedChart
data={chartData}
margin={{ top: 10, right: 20, bottom: 10, left: 0 }}
>
<CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.dataBorder} />
<XAxis
dataKey="indice"
label={{ value: "Amostra", position: "insideBottom", offset: -2 }}
tick={{ fontSize: 11 }}
/>
<YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
<Tooltip
itemSorter={ordemDeclarada}
formatter={formatarValorTooltip}
labelFormatter={(l) => `Amostra ${l}`}
/>
<Legend itemSorter={null} />

{/* Zona de especificação (LSE→LIE) */}
{data.spec.lse !== null && data.spec.lie !== null && (
<ReferenceArea
y1={data.spec.lie}
y2={data.spec.lse}
fill={CHART_COLORS.sectionChain}
fillOpacity={0.6}
label={{ value: "Spec", fontSize: 9, fill: CHART_COLORS.mist }}
/>
)}

{/* Linha central (target ou μ) — DS §CEP "linha de média Saffron". */}
<ReferenceLine
y={data.spec.target ?? data.media}
stroke={CHART_COLORS.saffron}
strokeWidth={1.5}
label={{ value: "μ", fontSize: 10, fill: CHART_COLORS.saffron }}
/>

{/* Limites de controle 3σ */}
<ReferenceLine
y={data.ucl}
stroke={CHART_COLORS.blockDot}
strokeDasharray="6 4"
label={{ value: "UCL", fontSize: 9, fill: CHART_COLORS.blockDot }}
/>
<ReferenceLine
y={data.lcl}
stroke={CHART_COLORS.blockDot}
strokeDasharray="6 4"
label={{ value: "LCL", fontSize: 9, fill: CHART_COLORS.blockDot }}
/>

{/* DS §CEP: "pontos verdes conformes + vermelhos fora" — aqui o
conforme usa o dot de status ok, não mais o verde do tema antigo. */}
<Line
type="monotone"
dataKey="valor"
stroke={CHART_COLORS.okDot}
strokeWidth={2}
dot={(props: { payload?: { foraControle?: boolean }; cx?: number; cy?: number }) => {
const isNc = props.payload?.foraControle;
return (
<circle
key={`dot-${props.cx}-${props.cy}`}
cx={props.cx}
cy={props.cy}
r={isNc ? 5 : 3}
fill={isNc ? CHART_COLORS.blockDot : CHART_COLORS.okDot}
stroke={isNc ? CHART_COLORS.blockDark : CHART_COLORS.okDot}
strokeWidth={1}
/>
);
}}
activeDot={{ r: 6 }}
/>
</ComposedChart>
</ResponsiveContainer>
</div>

<p className="text-app-label text-lichen mt-2">
{data.n} amostra(s) · Especificação:{" "}
{data.spec.lie !== null
? `${data.spec.lie.toFixed(2).replace(".", ",")}`
: "−∞"}{" "}
a{" "}
{data.spec.lse !== null
? `${data.spec.lse.toFixed(2).replace(".", ",")}`
: "+∞"}
</p>
</div>
);
}

function Stat({ label, value }: { label: string; value: string }) {
return (
<div>
<dt className="text-app-label uppercase text-lichen">{label}</dt>
<dd className="font-sans font-bold text-forest-ink">{value}</dd>
</div>
);
}

function EmptyState() {
return (
<div
className="text-center py-8 text-app-body text-lichen"
data-testid="cep-chart-empty"
>
<div className="font-sans font-semibold text-forest-ink text-sm mb-1">
Dados insuficientes para CEP
</div>
<p>
São necessárias no mínimo 2 amostras do parâmetro selecionado nesta obra
para gerar a carta de controle.
</p>
</div>
);
}
