"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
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
} from "recharts";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { CepSeriesData } from "@/lib/cep/series";
import { MIN_AMOSTRAS_CEP, MIN_AMOSTRAS_LIMITES_FIRMES } from "@/lib/cep/stats";
import {
  fundirLinhas,
  comUnidade,
  dataLocalExibicao,
  descreverCarta,
  dominioEixoY,
  linhasReferencia,
  situacaoPonto,
  valoresDistantes,
  type LinhaReferencia,
  type SituacaoPonto,
} from "@/lib/cep/carta";
import { calcularLayout, LARGURA_ESTREITA, type RotuloLayout } from "@/lib/cep/layout";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import type { ParametroFPChave } from "@/lib/domain/ciclo_vida_pavimento/parametros_fp";
import { CHART_COLORS, ordemDeclarada } from "@/lib/theme/chart-colors";

/**
 * CepChart (T-41) — carta de controle Shewhart (individuals chart).
 *
 * Gráfico de linha da série de medições, com:
 * - eixo vertical que SEMPRE contém os pontos e todas as linhas (lib/cep/carta.ts);
 * - cada linha com rótulo escrito (nome + valor + unidade) e traço próprio
 *   (contínua = especificação, tracejada = controle, pontilhada = média, traço-ponto = alvo);
 * - ponto fora do limite com forma diferente (losango = controle, triângulo = especificação);
 * - legenda de texto, descrição para leitor de tela e tabela equivalente recolhida.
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
// Constantes de desenho
// ----------------------------------------------------------------------------

const ALTURA = 288;
const MARGEM = { top: 12, right: 12, bottom: 8, left: 4 };
const ALTURA_EIXO_X = 48;
const LARGURA_EIXO_Y = 56;

const TRACO: Record<LinhaReferencia["estilo"], string | undefined> = {
  continua: undefined,
  tracejada: "6 4",
  pontilhada: "2 3",
  traco_ponto: "8 3 2 3",
};

const ESTILO_LINHA: Record<LinhaReferencia["chave"], { cor: string; largura: number }> = {
  lse: { cor: CHART_COLORS.blockDark, largura: 2 },
  lie: { cor: CHART_COLORS.blockDark, largura: 2 },
  ucl: { cor: CHART_COLORS.blockDot, largura: 1.5 },
  lcl: { cor: CHART_COLORS.blockDot, largura: 1.5 },
  media: { cor: CHART_COLORS.saffron, largura: 2 },
  alvo: { cor: CHART_COLORS.lichen, largura: 1.5 },
};

const SITUACAO: Record<
  SituacaoPonto,
  { selo: StatusBadgeStatus; rotulo: string }
> = {
  dentro: { selo: "aprovado", rotulo: "Dentro dos limites" },
  fora_controle: { selo: "atencao", rotulo: "Fora do controle" },
  fora_especificacao: { selo: "reprovado", rotulo: "Fora da especificação" },
  fora_ambos: { selo: "reprovado", rotulo: "Fora da especificação e do controle" },
};

// ----------------------------------------------------------------------------

interface PontoDesenho {
  indice: number;
  data: string;
  valor: number;
  situacao: SituacaoPonto;
  distante: boolean;
  fichaId: string | null;
  fichaCodigo: string | null;
}

/** Forma do marcador: círculo = dentro; losango = fora do controle; triângulo = fora da especificação. */
function Marcador({ situacao, x = 0, y = 0 }: { situacao: SituacaoPonto; x?: number; y?: number }) {
  if (situacao === "dentro") {
    return <circle cx={x} cy={y} r={3.5} fill={CHART_COLORS.okDot} stroke={CHART_COLORS.okDot} strokeWidth={1} />;
  }
  const props = { fill: CHART_COLORS.blockDot, stroke: CHART_COLORS.blockDark, strokeWidth: 1.5 };
  if (situacao === "fora_controle") {
    return <polygon points={`${x},${y - 7} ${x + 7},${y} ${x},${y + 7} ${x - 7},${y}`} {...props} />;
  }
  return <polygon points={`${x},${y - 7} ${x + 7},${y + 6} ${x - 7},${y + 6}`} {...props} />;
}

/**
 * Rótulo de uma linha, na calha à direita da área de desenho (posição calculada em lib/cep/layout.ts):
 * nenhuma linha nem a série chega ali, então nada passa pelo texto. Um traço fino, na cor da linha, liga
 * o fim da linha ao rótulo; fica inclinado (`data-guia`) quando o rótulo teve de sair da altura da linha.
 */
function RotuloLinha({
  rotulo,
  plotX1,
  cor,
}: {
  rotulo: RotuloLayout;
  plotX1: number;
  cor: string;
}) {
  return (
    <g>
      <line
        data-conector=""
        {...(rotulo.deslocado ? { "data-guia": "" } : {})}
        x1={plotX1}
        x2={rotulo.caixa.x - 2}
        y1={rotulo.yLinha}
        y2={rotulo.yCentro}
        stroke={cor}
        strokeWidth={1}
      />
      <text
        x={rotulo.caixa.x}
        y={rotulo.yCentro}
        textAnchor="start"
        dominantBaseline="central"
        fontSize={11}
        fontWeight={600}
        fill={cor}
      >
        {rotulo.texto}
      </text>
    </g>
  );
}

function DicaDoPonto({
  active,
  payload,
  casas,
  unidade,
}: {
  active?: boolean;
  payload?: { payload?: PontoDesenho }[];
  casas: number;
  unidade: string;
}) {
  const p = active ? payload?.[0]?.payload : undefined;
  if (!p) return null;
  const s = SITUACAO[p.situacao];
  return (
    <div
      className="bg-paper border border-subtle rounded-md px-3 py-2 text-app-body shadow-md max-w-[240px]"
      data-testid="cep-dica"
    >
      <div className="font-semibold text-forest-ink">Amostra {p.indice}</div>
      <div className="text-lichen">Data do ensaio: {dataLocalExibicao(p.data)}</div>
      <div className="font-mono tabular-nums text-forest-ink">{comUnidade(p.valor, casas, unidade)}</div>
      <div className="text-lichen">Ficha: {p.fichaCodigo ?? "sem ficha"}</div>
      <div className="mt-1 flex items-center gap-1.5 text-forest-ink">
        <svg width={16} height={16} viewBox="-8 -8 16 16" aria-hidden="true">
          <Marcador situacao={p.situacao} />
        </svg>
        <span className="font-semibold">{s.rotulo}</span>
      </div>
      {p.distante && <div className="mt-1 text-lichen">Valor muito distante dos demais.</div>}
    </div>
  );
}

function ChartBody({ data }: { data: CepSeriesData }) {
  const [largura, setLargura] = useState(600);
  const aoRedimensionar = useCallback((w: number) => setLargura(w), []);
  const estreito = largura < LARGURA_ESTREITA;

  // Decisão do dono: a regra dos 3σ não muda; com poucos resultados a tela avisa que os limites são provisórios.
  const aviso =
    data.n < MIN_AMOSTRAS_LIMITES_FIRMES
      ? `Poucos resultados (${data.n} de ${MIN_AMOSTRAS_LIMITES_FIRMES}): limites de controle provisórios.`
      : null;

  const { pontos, linhas, eixo, resumo, distantes, temSpec } = useMemo(() => {
    const idxDistantes = new Set(valoresDistantes(data.pontos.map((p) => p.valor)));
    const pts: PontoDesenho[] = data.pontos.map((p, i) => ({
      indice: p.indice + 1, // 1-based para exibição
      data: p.data,
      valor: p.valor,
      situacao: situacaoPonto(p.valor, data.spec, data.ucl, data.lcl),
      distante: idxDistantes.has(i),
      fichaId: p.fichaId,
      fichaCodigo: p.fichaCodigo,
    }));
    const lns = linhasReferencia({ spec: data.spec, media: data.media, ucl: data.ucl, lcl: data.lcl });
    const ex = dominioEixoY(
      pts.map((p) => p.valor),
      lns.map((l) => l.valor)
    );
    return {
      pontos: pts,
      linhas: lns,
      eixo: ex,
      distantes: idxDistantes.size,
      temSpec: data.spec.lse !== null || data.spec.lie !== null,
      resumo: descreverCarta({
        rotuloParametro: data.label,
        unidade: data.unidade,
        valores: pts.map((p) => p.valor),
        foraControle: pts.filter((p) => p.situacao === "fora_controle" || p.situacao === "fora_ambos").length,
        foraEspecificacao: pts.filter((p) => p.situacao === "fora_especificacao" || p.situacao === "fora_ambos").length,
        distantes: idxDistantes.size,
        casas: ex.casas,
        aviso: aviso ?? undefined,
      }),
    };
  }, [data, aviso]);

  const fmt = (v: number) => comUnidade(v, eixo.casas, data.unidade);

  // Rótulos por cálculo (sem medir o DOM), numa calha à direita da área de desenho: nenhuma linha nem a
  // série chega lá. Ver lib/cep/layout.ts (regra de largura e de quem cede).
  const grupos = useMemo(() => fundirLinhas(linhas), [linhas]);
  const layout = calcularLayout({
    largura,
    altura: ALTURA,
    margem: MARGEM,
    larguraEixoY: LARGURA_EIXO_Y,
    alturaEixoX: ALTURA_EIXO_X,
    eixo,
    grupos,
    valores: pontos.map((p) => p.valor),
    formatar: fmt,
  });
  const tituloY = data.unidade ? `${data.label} (${data.unidade})` : data.label;
  const tituloX = estreito ? "Nº da amostra" : "Número da amostra (em ordem de data do ensaio)";

  return (
    <div data-testid="cep-chart-body">
      {/* Resumo estatístico */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-app-body">
        <Stat label="Média (μ)" value={formatarValorTooltip(data.media)} />
        <Stat label="Desvio (σ)" value={formatarValorTooltip(data.desvio)} />
        <Stat label="UCL (μ+3σ)" value={formatarValorTooltip(data.ucl)} />
        <Stat label="LCL (μ−3σ)" value={formatarValorTooltip(data.lcl)} />
      </div>

      {aviso && <AvisoPoucos texto={aviso} testId="cep-aviso-poucos" />}

      <div className="h-72 w-full" data-testid="cep-chart-canvas" role="img" aria-label={resumo}>
        <ResponsiveContainer width="100%" height="100%" onResize={aoRedimensionar}>
          <ComposedChart
            data={pontos}
            margin={{ ...MARGEM, right: MARGEM.right + layout.calha }}
            accessibilityLayer={false}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.dataBorder} />
            <XAxis
              dataKey="indice"
              interval="preserveStartEnd"
              minTickGap={12}
              tick={{ fontSize: 11 }}
              height={ALTURA_EIXO_X}
              label={{ value: tituloX, position: "insideBottom", offset: 4, fontSize: 11, fill: CHART_COLORS.lichen }}
            />
            <YAxis
              type="number"
              domain={[eixo.min, eixo.max]}
              ticks={eixo.ticks}
              allowDataOverflow
              tickFormatter={(v: number) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: eixo.casas, maximumFractionDigits: eixo.casas }).format(v)}
              tick={{ fontSize: 11 }}
              width={LARGURA_EIXO_Y}
              label={{ value: tituloY, angle: -90, position: "insideLeft", offset: 8, fontSize: 11, fill: CHART_COLORS.lichen, style: { textAnchor: "middle" } }}
            />
            <Tooltip
              itemSorter={ordemDeclarada}
              isAnimationActive={false}
              content={<DicaDoPonto casas={eixo.casas} unidade={data.unidade} />}
            />

            {/* Zona de especificação (entre os dois limites) */}
            {data.spec.lse !== null && data.spec.lie !== null && (
              <ReferenceArea
                y1={data.spec.lie}
                y2={data.spec.lse}
                fill={CHART_COLORS.sectionChain}
                fillOpacity={0.6}
              />
            )}

            {grupos.flatMap((g, gi) =>
              g.linhas.map((l, li) => {
                const est = ESTILO_LINHA[l.chave];
                // Só a primeira linha do grupo leva o rótulo; sem rótulo (modo "nenhum" ou cedeu), a linha fica só na legenda.
                const rotulo = li === 0 ? layout.rotulos[gi] : null;
                return (
                  <ReferenceLine
                    key={l.chave}
                    y={l.valor}
                    stroke={est.cor}
                    strokeWidth={est.largura}
                    strokeDasharray={TRACO[l.estilo]}
                    ifOverflow="visible"
                    label={
                      rotulo
                        ? { content: () => <RotuloLinha rotulo={rotulo} plotX1={layout.plot.x1} cor={est.cor} /> }
                        : undefined
                    }
                  />
                );
              })
            )}

            <Line
              type="linear"
              dataKey="valor"
              stroke={CHART_COLORS.okDot}
              strokeWidth={2}
              isAnimationActive={false}
              dot={(props: { payload?: PontoDesenho; cx?: number; cy?: number; index?: number }) => {
                const p = props.payload;
                if (!p || props.cx === undefined || props.cy === undefined) return <g key={`dot-${props.index}`} />;
                return (
                  <g key={`dot-${props.index}`}>
                    {p.distante && (
                      <circle cx={props.cx} cy={props.cy} r={11} fill="none" stroke={CHART_COLORS.blockDark} strokeWidth={1.5} strokeDasharray="2 2" />
                    )}
                    <Marcador situacao={p.situacao} x={props.cx} y={props.cy} />
                  </g>
                );
              }}
              activeDot={{ r: 7, fill: "none", stroke: CHART_COLORS.forestInk, strokeWidth: 2 }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <Legenda linhas={linhas} fmt={fmt} temSpec={temSpec} distantes={distantes} provisorio={aviso !== null} />

      <p className="text-app-label text-lichen mt-2">
        {data.n} amostra(s) · Especificação: {textoEspecificacao(data, eixo.casas)}
      </p>

      <TabelaEquivalente pontos={pontos} casas={eixo.casas} unidade={data.unidade} aviso={aviso} />
    </div>
  );
}

function textoEspecificacao(data: CepSeriesData, casas: number): string {
  const { lse, lie } = data.spec;
  const f = (v: number) => comUnidade(v, Math.max(casas, 2), data.unidade);
  if (lse !== null && lie !== null) return `de ${f(lie)} a ${f(lse)}`;
  if (lse !== null) return `só limite superior: ${f(lse)}`;
  if (lie !== null) return `só limite inferior: ${f(lie)}`;
  return "sem limites de especificação";
}

/** Legenda de texto: nome por extenso, valor e traço de cada linha; forma e palavra de cada tipo de ponto. */
function Legenda({
  linhas,
  fmt,
  temSpec,
  distantes,
  provisorio,
}: {
  linhas: LinhaReferencia[];
  fmt: (v: number) => string;
  temSpec: boolean;
  distantes: number;
  provisorio: boolean;
}) {
  const tiposPonto: SituacaoPonto[] = temSpec
    ? ["dentro", "fora_controle", "fora_especificacao"]
    : ["dentro", "fora_controle"];
  return (
    <div className="mt-3 text-app-label text-forest-ink" data-testid="cep-legenda">
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
        {linhas.map((l) => (
          <li key={l.chave} className="flex items-center gap-2">
            <svg width={32} height={8} aria-hidden="true" className="shrink-0" data-estilo={l.estilo}>
              <line
                x1={0}
                x2={32}
                y1={4}
                y2={4}
                stroke={ESTILO_LINHA[l.chave].cor}
                strokeWidth={ESTILO_LINHA[l.chave].largura}
                strokeDasharray={TRACO[l.estilo]}
              />
            </svg>
            <span>
              {l.descricao}
              {provisorio && (l.chave === "ucl" || l.chave === "lcl") ? " — provisório" : ""}: <span className="font-mono tabular-nums font-semibold">{fmt(l.valor)}</span>
            </span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 mt-2">
        {tiposPonto.map((t) => (
          <li key={t} className="flex items-center gap-1.5">
            <svg width={16} height={16} viewBox="-8 -8 16 16" aria-hidden="true" className="shrink-0">
              <Marcador situacao={t} />
            </svg>
            <span>{t === "fora_controle" ? "Fora do controle (além de ±3σ)" : SITUACAO[t].rotulo}</span>
          </li>
        ))}
        {distantes > 0 && (
          <li className="flex items-center gap-1.5">
            <svg width={16} height={16} viewBox="-8 -8 16 16" aria-hidden="true" className="shrink-0">
              <circle r={7} fill="none" stroke={CHART_COLORS.blockDark} strokeWidth={1.5} strokeDasharray="2 2" />
            </svg>
            <span>Muito distante dos demais (mantido no gráfico)</span>
          </li>
        )}
      </ul>
    </div>
  );
}

/** Aviso de poucos resultados: ícone + texto, nos tokens de atenção já usados pelo StatusBadge. */
function AvisoPoucos({ texto, testId }: { texto: string; testId: string }) {
  return (
    <p
      className="flex items-start gap-2 rounded-md px-3 py-2 mb-3 bg-status-warn-bg text-status-warn-text text-app-body"
      data-testid={testId}
    >
      <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true" className="shrink-0 mt-0.5">
        <path d="M8 1.5 15 14H1L8 1.5Z" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />
        <path d="M8 6v3.5M8 11.5v.5" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
      </svg>
      <span>{texto}</span>
    </p>
  );
}

function TabelaEquivalente({
  pontos,
  casas,
  unidade,
  aviso,
}: {
  pontos: PontoDesenho[];
  casas: number;
  unidade: string;
  aviso: string | null;
}) {
  return (
    <details className="mt-3" data-testid="cep-tabela">
      <summary className="cursor-pointer text-app-body font-semibold text-forest-ink min-h-11 flex items-center">
        Ver dados em tabela
      </summary>
      {aviso && <AvisoPoucos texto={aviso} testId="cep-aviso-poucos-tabela" />}
      <div className="overflow-x-auto">
        <table className="w-full text-app-label">
          <caption className="sr-only">Resultados da carta de controle, do mais antigo ao mais recente</caption>
          <thead>
            <tr className="text-left text-lichen uppercase">
              <th scope="col" className="py-1 pr-3">Nº</th>
              <th scope="col" className="py-1 pr-3">Data do ensaio</th>
              <th scope="col" className="py-1 pr-3 text-right">Valor</th>
              <th scope="col" className="py-1 pr-3">Ficha</th>
              <th scope="col" className="py-1">Situação</th>
            </tr>
          </thead>
          <tbody>
            {pontos.map((p) => {
              const s = SITUACAO[p.situacao];
              return (
                <tr key={p.indice} className="border-t border-subtle align-top">
                  <td className="py-1 pr-3 font-mono tabular-nums">{p.indice}</td>
                  <td className="py-1 pr-3 font-mono tabular-nums whitespace-nowrap">{dataLocalExibicao(p.data)}</td>
                  <td className="py-1 pr-3 font-mono tabular-nums text-right whitespace-nowrap">{comUnidade(p.valor, casas, unidade)}</td>
                  <td className="py-1 pr-3 font-mono">
                    {p.fichaId && p.fichaCodigo ? (
                      <Link href={`/fichas/${p.fichaId}`} className="underline">
                        {p.fichaCodigo}
                      </Link>
                    ) : (
                      p.fichaCodigo ?? "sem ficha"
                    )}
                  </td>
                  <td className="py-1">
                    <StatusBadge status={s.selo} label={s.rotulo} />
                    {p.distante && <span className="ml-2 text-lichen">muito distante dos demais</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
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
        Dados insuficientes para a carta de controle
      </div>
      <p>
        {`São necessários ao menos ${MIN_AMOSTRAS_CEP} resultados do parâmetro selecionado, nesta obra, para calcular os limites de controle.`}
      </p>
    </div>
  );
}
