import { getCepSeries, parametrosCepAtivos, type CepKpiParametro } from "@/lib/cep/series";
import type { ParametroFPChave } from "@/lib/domain/ciclo_vida_pavimento/parametros_fp";
import { classificarCpk } from "@/lib/cep/stats";
import { CepSectionClient } from "./CepSectionClient";

/**
 * CepSection (T-41) — seção CEP do dashboard de Qualidade.
 *
 * Server Component. Recebe os KPIs CEP (μ/σ/Cpk chips) já buscados pelo
 * `getKpiDashboard`, e busca a série Shewhart do parâmetro selecionado para
 * o gráfico. A troca de parâmetro é tratada pelo client wrapper via query
 * param (`?cep=grau_compactacao`), que re-executa este server component.
 *
 * Layout:
 *   ┌─ Chips Cpk por parâmetro (capaz/marginal/incapaz) ──┐
 *   ├─ CepChart (carta Shewhart do parâmetro ativo) ───────┤
 *   └──────────────────────────────────────────────────────┘
 */

export interface CepSectionProps {
  /** KPIs agregados (do getKpiDashboard). */
  kpis: CepKpiParametro[];
  /** Parâmetro selecionado para o gráfico (default: primeiro ativo com dados). */
  parametroInicial?: ParametroFPChave;
  obraId: string;
}

export async function CepSection({
  kpis,
  parametroInicial,
  obraId,
}: CepSectionProps) {
  const parametros = parametrosCepAtivos();

  // Resolve parâmetro inicial: explícito, ou primeiro ativo, ou GC default.
  const parametroAtivo: ParametroFPChave =
    parametroInicial ??
    (parametros.length > 0 ? parametros[0].chave : "grau_compactacao");

  // Busca a série do parâmetro ativo (server-side). null quando <2 pontos.
  const series = await getCepSeries(obraId, parametroAtivo);

  // Converte readonly→mutable para a prop do client component.
  const parametrosArr = parametros.map((p) => ({ chave: p.chave, label: p.label }));

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="qualidade-cep-section"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-3">
        Controle estatístico de processo (CEP)
      </h2>

      {/* Chips de Cpk por parâmetro */}
      <div className="flex flex-wrap gap-3 mb-5">
        {kpis.length === 0 ? (
          <p className="text-app-body text-lichen" data-testid="cep-chips-empty">
            Nenhum dado de CEP no período.
          </p>
        ) : (
          kpis.map((k) => <CpkChip key={k.parametro} kpi={k} />)
        )}
      </div>

      {/* Gráfico Shewhart (client wrapper para o seletor) */}
      <CepSectionClient
        series={series}
        parametroAtivo={parametroAtivo}
        parametros={parametrosArr}
      />
    </section>
  );
}

// ----------------------------------------------------------------------------

function CpkChip({ kpi }: { kpi: CepKpiParametro }) {
  // Cpk ausente (sem limites de especificação ou sem dispersão) não é "incapaz": é "sem cálculo", neutro.
  const status = kpi.cpk === null ? "sem_calculo" : classificarCpk(kpi.cpk);
  const colorClass =
    status === "capaz"
      ? "bg-green-50 border-green-success text-green-success"
      : status === "marginal"
      ? "bg-yellow-50 border-attention text-attention"
      : status === "sem_calculo"
      ? "bg-parchment border-subtle text-lichen"
      : "bg-red-50 border-danger text-danger";

  const cpkLabel =
    kpi.cpk !== null ? kpi.cpk.toFixed(2).replace(".", ",") : "sem cálculo";

  return (
    <div
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-app-body ${colorClass}`}
      data-testid={`cep-chip-${kpi.parametro}`}
      data-cpk-status={status}
    >
      <span className="font-sans font-semibold">{kpi.label}</span>
      <span className="font-mono font-bold">Cpk {cpkLabel}</span>
      <span className="text-label-xs opacity-75">({kpi.n} am.)</span>
    </div>
  );
}
