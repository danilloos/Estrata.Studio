"use client";

import { ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import type { PontoGranulometria } from "@/lib/domain/ficha_catalogo/FE09_granulometria_agregados";
import { CHART_COLORS, ordemDeclarada } from "@/lib/theme/chart-colors";

/**
 * Gráfico "Distribuição granulométrica" da FE09 (T-232, RF017): % passando × abertura da peneira (mm, escala
 * logarítmica, maior abertura à esquerda, como na ficha impressa) e a faixa de trabalho (mín/máx tracejados)
 * quando preenchida. Os dados vêm calculados do painel; aqui só desenha. A tabela abaixo repete os pontos para
 * leitor de tela e conferência (o gráfico não é o único canal da informação).
 */
export interface GradeGraficoGranulometriaProps {
  pontos: readonly PontoGranulometria[];
  /** Material/procedência, para o título (ex.: Brita 3/4"). */
  titulo?: string;
}

const fmt = (n: number | null) => (n === null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }));

export function GradeGraficoGranulometria({ pontos, titulo }: GradeGraficoGranulometriaProps) {
  const temFaixa = pontos.some((p) => p.min !== null || p.max !== null);
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-4 space-y-3"
      data-testid="grade-grafico-granulometria"
      aria-label="Distribuição granulométrica"
    >
      <h3 className="font-sans font-bold text-forest-ink text-sm">
        Distribuição granulométrica{titulo ? ` — ${titulo}` : ""}
      </h3>
      {pontos.length === 0 ? (
        <p className="text-app-body text-lichen">Preencha o retido acumulado das peneiras para ver o gráfico.</p>
      ) : (
        <>
          {temFaixa && (
            <p className="text-app-label text-lichen">Faixa de trabalho: linhas tracejadas (mín. e máx. por peneira).</p>
          )}
          <div className="h-72 w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              {/* recharts 3 liga `accessibilityLayer` por padrão (svg com tabIndex 0): aqui o gráfico está em aria-hidden e a tabela abaixo é o canal acessível. */}
              <ComposedChart accessibilityLayer={false} data={[...pontos]} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                <CartesianGrid stroke={CHART_COLORS.dataBorder} />
                <XAxis
                  dataKey="mm"
                  type="number"
                  scale="log"
                  domain={[0.05, 100]}
                  reversed
                  allowDataOverflow
                  ticks={[0.075, 0.15, 0.3, 0.6, 1.2, 2.4, 4.8, 9.5, 19.1, 38, 76.2]}
                  tickFormatter={(v: number) => fmt(v)}
                  label={{ value: "Abertura das peneiras (mm)", position: "insideBottom", offset: -2, fill: CHART_COLORS.mist }}
                  stroke={CHART_COLORS.mist}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v: number) => `${v}`}
                  label={{ value: "% passando", angle: -90, position: "insideLeft", fill: CHART_COLORS.mist }}
                  stroke={CHART_COLORS.mist}
                />
                <Tooltip itemSorter={ordemDeclarada} formatter={(v: unknown) => (typeof v === "number" ? `${fmt(v)} %` : "—")} labelFormatter={(mm: unknown) => `${fmt(Number(mm))} mm`} />
                <Legend itemSorter={null} />
                <Line type="monotone" dataKey="passante" name="Amostra" stroke={CHART_COLORS.chartTeal} strokeWidth={2} dot isAnimationActive={false} />
                {temFaixa && (
                  <Line type="monotone" dataKey="min" name="Faixa de trabalho (mín.)" stroke={CHART_COLORS.saffron} strokeDasharray="6 4" dot={false} connectNulls isAnimationActive={false} />
                )}
                {temFaixa && (
                  <Line type="monotone" dataKey="max" name="Faixa de trabalho (máx.)" stroke={CHART_COLORS.blockDot} strokeDasharray="6 4" dot={false} connectNulls isAnimationActive={false} />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <table className="w-full text-[13px] border-collapse" data-testid="grade-grafico-granulometria-tabela">
            <caption className="sr-only">Pontos do gráfico de distribuição granulométrica</caption>
            <thead>
              <tr className="text-left text-lichen">
                <th scope="col">Peneira</th>
                <th scope="col">Abertura (mm)</th>
                <th scope="col">% passando</th>
                {temFaixa && <th scope="col">Faixa (%)</th>}
              </tr>
            </thead>
            <tbody>
              {pontos.map((p) => (
                <tr key={p.mm}>
                  <th scope="row" className="font-medium">{p.rotulo}</th>
                  <td>{fmt(p.mm)}</td>
                  <td>{fmt(p.passante)}</td>
                  {temFaixa && <td>{p.min === null && p.max === null ? "—" : `${fmt(p.min)} a ${fmt(p.max)}`}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
