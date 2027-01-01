import { logger } from "@/lib/logger";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { hojeLocal } from "@/lib/domain/format";
import { inicioMesSeguinte } from "@/lib/domain/mes";
import { getCepKpi, type CepKpiParametro } from "@/lib/cep/series";

/**
 * Queries server-only para KPIs de Qualidade (T-40.0 dashboard /qualidade).
 *
 * Spec §7 define 4 cards principais. Cards 1, 2 e 4 calculam direto da tabela
 * `ficha_en_saio`; o card 3 (FP médio) consome a view SQL `vw_kpi_fp_medio`
 * (mig 0018), que agrega `avg(fp_calculado)` sobre `lote_usinagem`. A seção
 * CEP (T-41) consome `vw_kpi_cep` (mig 0020) via `getCepKpi`.
 *
 * Métricas (espelham spec §7):
 *   1. **Ensaios no mês** — count fichas WHERE status='validado' AND
 *      data_ensaio ∈ [ano-mes].
 *   2. **Taxa NC** — reprovado / (reprovado + validado) no mês, em %.
 *   3. **FP médio** — `vw_kpi_fp_medio.fp_medio` (round(avg(fp_calculado),3))
 *      sobre lotes usinados no mês. `null` quando nenhum lote tem FP calculado
 *      (T-32: o FP é recalculado automaticamente ao salvar ensaio vinculado).
 *   4. **Pendências** — count fichas WHERE status ∈ {rascunho, em_coleta,
 *      em_ensaio} (qualquer mês — abertas agora).
 *   5. **CEP** — `vw_kpi_cep` (T-41): μ/σ/Cpk por parâmetro FP ativo Wave 1
 *      (grau_compactacao, teor_betume). Alimenta a seção de cartas Shewhart.
 *
 * RLS filtra por tenant+obra automaticamente (as views herdam as policies das
 * tabelas base por não serem SECURITY DEFINER). Não há auth aqui — page.tsx
 * já validou `requireActiveObra`.
 */

export interface KpiDashboardData {
  /** Ano/mês referência (formato YYYY-MM). */
  anoMes: string;
  ano: number;
  mes: number;
  cards: {
    ensaiosNoMes: {
      valor: number;
      total: number;
    };
    taxaNc: {
      /** Percentual 0-100. null quando não há amostras (div zero). */
      percentual: number | null;
      reprovados: number;
      validados: number;
    };
    fpMedio: {
      /** avg(fp_calculado) no mês via vw_kpi_fp_medio. null = sem lotes com FP. */
      valor: number | null;
      pendente: boolean;
    };
    pendencias: {
      total: number;
      rascunho: number;
      emColeta: number;
      emEnsaio: number;
    };
    /** T-41: KPIs CEP (μ/σ/Cpk) por parâmetro ativo no mês. */
    cep: CepKpiParametro[];
  };
}

/** Indicadores de NC da obra (função `nc_indicadores`, 0243). Contagens; a tela faz a divisão. */
export interface NcIndicadores {
  /** Do mês. */
  abertas_mes: number;
  canceladas_mes: number;
  /** Categoria do cancelamento → quantas no mês; `sem_categoria` para as anteriores à 0230. */
  categorias: Record<string, number>;
  /** Média do mês, em dias; null sem cancelada. */
  dias_ate_cancelar: number | null;
  /** Desde o início da obra. */
  encerradas: number;
  encerradas_voltaram: number;
  canceladas: number;
  canceladas_voltaram: number;
  /** Só as já respondidas ou com o prazo vencido; as outras estão em `contestacoes_esperando`. */
  contestacoes: number;
  contestacoes_no_prazo: number;
  contestacoes_esperando: number;
}

/** `anoMes` = "yyyy-mm". Erro devolve null: a tela avisa em vez de mostrar zero. */
export async function getNcIndicadores(obraId: string, anoMes: string): Promise<NcIndicadores | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("nc_indicadores", { p_obra: obraId, p_mes: `${anoMes}-01` });
  if (error || !data) {
    logger.warn({ err: error }, "[qualidade.getNcIndicadores]");
    return null;
  }
  return data as unknown as NcIndicadores;
}

/**
 * Lê todos os KPIs do dashboard em uma única chamada (Promise.all).
 *
 * Estratégia:
 *   - 1 query COUNT(*) WHERE status='validado' AND date_trunc('month', data_ensaio) = ano-mes
 *   - 1 query COUNT(*) WHERE status='reprovado' AND date_trunc('month', data_ensaio) = ano-mes
 *   - 1 query COUNT(*) WHERE status IN ('rascunho','em_coleta','em_ensaio') GROUP BY status
 *
 * Usa 3 queries em paralelo. Alternativa: view SQL `vw_kpi_cumprimento`.
 *
 * `anoMes` default = mês atual no calendário de Brasília. O caller pode override.
 */
export async function getKpiDashboard(
  obraId: string,
  anoMes?: { ano: number; mes: number }
): Promise<KpiDashboardData> {
  const [anoHoje, mesHoje] = hojeLocal().split("-").map(Number);
  const ano = anoMes?.ano ?? anoHoje;
  const mes = anoMes?.mes ?? mesHoje;
  const anoMesStr = `${ano}-${String(mes).padStart(2, "0")}`;

  const supabase = await createServerClient();

  // Filtra por ano-mês usando gte/lte em data_ensaio (mesma semântica de
  // date_trunc('month', ...) sem depender de function index).
  const inicioMes = `${anoMesStr}-01`;
  const fimMes = inicioMesSeguinte(anoMesStr); // limite exclusivo (.lt): 1º dia do mês seguinte

  // ----------------------------------------------------------------------------
  // 1 + 2 — Ensaios validados e reprovados no mês (mesmo filtro de data).
  // ----------------------------------------------------------------------------
  const [validadosResp, reprovadosResp, pendenciasResp, fpResp, cep] =
    await Promise.all([
      supabase
        .from("ficha_en_saio")
        .select("id", { count: "exact", head: true })
        .eq("obra_id", obraId)
        .eq("status", "validado")
        .is("excluido_em", null)
        .gte("data_ensaio", inicioMes)
        .lt("data_ensaio", fimMes),
      supabase
        .from("ficha_en_saio")
        .select("id", { count: "exact", head: true })
        .eq("obra_id", obraId)
        .eq("status", "reprovado")
        .is("excluido_em", null)
        .gte("data_ensaio", inicioMes)
        .lt("data_ensaio", fimMes),
      supabase
        .from("ficha_en_saio")
        .select("status")
        .eq("obra_id", obraId)
        .is("excluido_em", null)
        .in("status", ["rascunho", "em_coleta", "em_ensaio"]),
      // T-32: FP médio = vw_kpi_fp_medio (view agrega avg(fp_calculado) por
      // mês/obra). A view herda RLS de lote_usinagem (não é SECURITY DEFINER).
      // `mes` é date (date_trunc('month',...)::date) → formato YYYY-MM-01.
      supabase
        .from("vw_kpi_fp_medio")
        .select("fp_medio, lotos_no_periodo")
        .eq("obra_id", obraId)
        .eq("mes", inicioMes)
        .maybeSingle(),
      // T-41: KPIs CEP (μ/σ/Cpk) por parâmetro FP ativo no mês. Independente
      // das 4 queries acima — paralelizado de verdade (T-50, era sequencial).
      getCepKpi(obraId, { ano, mes }),
    ]);

  const validados = validadosResp.count ?? 0;
  const reprovados = reprovadosResp.count ?? 0;

  if (validadosResp.error) {
    logger.warn({ err: validadosResp.error }, "[qualidade.getKpiDashboard] validados");
  }
  if (reprovadosResp.error) {
    logger.warn({ err: reprovadosResp.error }, "[qualidade.getKpiDashboard] reprovados");
  }
  if (pendenciasResp.error) {
    logger.warn({ err: pendenciasResp.error }, "[qualidade.getKpiDashboard] pendencias");
  }
  if (fpResp.error) {
    logger.warn({ err: fpResp.error }, "[qualidade.getKpiDashboard] fpMedio");
  }

  // Conta pendências por status (cliente-side group by).
  const pendRows = pendenciasResp.data ?? [];
  const rascunho = pendRows.filter((r) => r.status === "rascunho").length;
  const emColeta = pendRows.filter((r) => r.status === "em_coleta").length;
  const emEnsaio = pendRows.filter((r) => r.status === "em_ensaio").length;
  const totalPendencias = pendRows.length;

  // T-32: FP médio direto da view (round(avg(fp_calculado),3)). A view só
  // retorna linha quando há lotes com fp_calculado no mês; caso contrário
  // `.maybeSingle()` dá `data=null` → fpMedio null.
  const fpMedioValor =
    fpResp.data && Number.isFinite(fpResp.data.fp_medio)
      ? fpResp.data.fp_medio
      : null;

  // Taxa NC: reprovados / (reprovados + validados). null quando div zero.
  const denominador = reprovados + validados;
  const taxaNcPercentual =
    denominador > 0 ? Math.round((reprovados / denominador) * 1000) / 10 : null;

  return {
    anoMes: anoMesStr,
    ano,
    mes,
    cards: {
      ensaiosNoMes: {
        valor: validados,
        total: validados + reprovados,
      },
      taxaNc: {
        percentual: taxaNcPercentual,
        reprovados,
        validados,
      },
      fpMedio: {
        // T-32: FP médio real = avg(fp_calculado) sobre lotes usinados no mês.
        valor: fpMedioValor,
        pendente: fpMedioValor === null,
      },
      pendencias: {
        total: totalPendencias,
        rascunho,
        emColeta,
        emEnsaio,
      },
      cep,
    },
  };
}
