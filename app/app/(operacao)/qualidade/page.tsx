import { exigirVerRelatorios } from "@/lib/auth";
import { getKpiDashboard, getNcIndicadores } from "@/lib/qualidade/queries";
import { QualidadeDashboard } from "./QualidadeDashboard";
import { IndicadoresNc } from "./IndicadoresNc";
import { CepSection } from "./CepSection";
import { parametrosCepAtivos } from "@/lib/cep/series";
import type { ParametroFPChave } from "@/lib/domain/ciclo_vida_pavimento/parametros_fp";

/**
 * Tela — Dashboard de Qualidade (T-40.0 + T-41 CEP).
 *
 * Server Component que busca KPIs do mês atual (calendário de Brasília) para a obra ativa e
 * passa para o client component. RLS filtra por tenant automaticamente.
 *
 * Visual: 4 cards principais + detalhamento de pendências por status + seção
 * CEP (T-41) com chips de Cpk e carta Shewhart.
 * Drilldown: cards clicáveis levam para /fichas com filtro pré-aplicado.
 *
 * Trilha de rastreabilidade:
 *   - Lê `ficha_en_saio` (T-40 foundation) — agregações por status + mês.
 *   - FP médio: view `vw_kpi_fp_medio` (T-32) agrega `avg(fp_calculado)` sobre
 *     `lote_usinagem`; o FP é recalculado ao salvar ensaio vinculado ao lote.
 *   - NC: função `nc_indicadores` (0243), seis indicadores de cancelamento, volta e contestação.
 *   - CEP: view `vw_kpi_cep` (T-41) agrega μ/σ sobre `ensaio.resultado.valor`;
 *     Cpk calculado em TS com limites do catálogo PARAMETROS_FP.
 */
const PARAMETROS_VALIDOS = new Set<string>(
  parametrosCepAtivos().map((p) => p.chave)
);

export default async function QualidadePage(
  props: {
    searchParams?: Promise<{ cep?: string }>;
  }
) {
  // P-04: indicadores são "Ver relatórios" — fiscal da usina e apontador voltam para /home.
  const obraId = await exigirVerRelatorios();
  const searchParams = await props.searchParams;
  const data = await getKpiDashboard(obraId);
  const indicadoresNc = await getNcIndicadores(obraId, data.anoMes);
  const nomeMes = new Date(Date.UTC(data.ano, data.mes - 1)).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });

  // Resolve parâmetro CEP inicial via query param (validado contra catálogo).
  const cepParam = searchParams?.cep;
  const parametroInicial: ParametroFPChave | undefined =
    cepParam && PARAMETROS_VALIDOS.has(cepParam)
      ? (cepParam as ParametroFPChave)
      : undefined;

  return (
    <>
      <QualidadeDashboard data={data} />
      <IndicadoresNc data={indicadoresNc} mes={`${nomeMes}/${data.ano}`} />
      <CepSection
        kpis={data.cards.cep}
        parametroInicial={parametroInicial}
        obraId={obraId}
      />
    </>
  );
}
