"use client";

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CHART_COLORS, ordemDeclarada } from "@/lib/theme/chart-colors";
import type { BiMensalRow } from "@/lib/bi/schema";

/**
 * ProducaoAplicacaoChart (T-102) — barras mensais de CBUQ produzida
 * (lotes usinados) × aplicada (campo), em toneladas.
 *
 * Client component: Recharts exige dimensões do DOM (ResponsiveContainer).
 * Dados vêm via props serializáveis do server component pai — sem fetch
 * client-side (mesmo padrão do CepChart).
 */

const TON_FORMATTER = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

/** Texto do tooltip. No recharts 3 o valor pode chegar `undefined`: mostra "—" em vez de "NaN t". */
export const formatarToneladasTooltip = (v?: unknown) =>
  typeof v === "number" || typeof v === "string" ? `${TON_FORMATTER.format(Number(v))} t` : "—";

export interface ProducaoAplicacaoChartProps {
  /** Série mensal (ordem cronológica) — típico: 12 rows de getProducaoAplicacaoMensal. */
  rows: BiMensalRow[];
}

export function ProducaoAplicacaoChart({ rows }: ProducaoAplicacaoChartProps) {
  const semDados = rows.every((r) => r.produzidaT === 0 && r.aplicadaT === 0);

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="bi-producao-aplicada-section"
    >
      <div className="mb-4">
        <h2 className="font-sans font-bold text-forest-ink text-sm">
          Produzida × Aplicada (12 meses)
        </h2>
        <p className="text-app-body text-lichen mt-0.5">
          CBUQ em toneladas por mês — lotes usinados vs aplicações no campo
        </p>
      </div>

      {semDados ? <EmptyState /> : <ChartBody rows={rows} />}
    </section>
  );
}

// ----------------------------------------------------------------------------

function ChartBody({ rows }: { rows: BiMensalRow[] }) {
  return (
    <div className="h-72 w-full" data-testid="bi-producao-aplicada-body">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.dataBorder} />
          <XAxis dataKey="mesLabel" tick={{ fontSize: 11 }} />
          <YAxis
            tick={{ fontSize: 11 }}
            width={56}
            tickFormatter={(v: number) => TON_FORMATTER.format(v)}
          />
          <Tooltip
            itemSorter={ordemDeclarada}
            formatter={formatarToneladasTooltip}
            labelFormatter={(l) => `${l}`}
          />
          <Legend itemSorter={null} />

          <Bar
            dataKey="produzidaT"
            name="Produzida (t)"
            fill={CHART_COLORS.okDot}
            radius={[3, 3, 0, 0]}
          />
          <Bar
            dataKey="aplicadaT"
            name="Aplicada (t)"
            fill={CHART_COLORS.saffron}
            radius={[3, 3, 0, 0]}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function EmptyState() {
  return (
    <div
      className="text-center py-8 text-app-body text-lichen"
      data-testid="bi-producao-aplicada-empty"
    >
      <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
        Sem produção nem aplicação no período
      </div>
      <p>Nenhum lote usinado ou aplicação lançada nos últimos 12 meses nesta obra.</p>
    </div>
  );
}
