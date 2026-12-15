import { logger } from "@/lib/logger";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { filtroLotesDaObra } from "@/lib/lote/escopo";
import {
  PARAMETROS_FP,
  getParametroFP,
  type ParametroFPChave,
} from "@/lib/domain/ciclo_vida_pavimento/parametros_fp";
import {
  calcularCpk,
  detectarPontosFora,
  limitesControle,
  MIN_AMOSTRAS_CEP,
  type Especificacao,
  type PontoSerie,
} from "./stats";

/**
 * Queries server-only para CEP (Controle Estatístico de Processo) — T-41.
 *
 * Duas funções:
 *   - `getCepKpi(obraId, mes)` — lê `vw_kpi_cep` (μ/σ agregados por mês),
 *     resolve limites do catálogo `PARAMETROS_FP`, computa Cpk. Usado pelos
 *     chips de Cpk no dashboard.
 *   - `getCepSeries(obraId, parametro)` — lê `ensaio` (pontos individuais),
 *     ordena por data, marca NC via WE Rule 1. Usado pelo gráfico Shewhart.
 *
 * **Single source of truth dos limites:** o catálogo TS `PARAMETROS_FP` é a
 * fonte canônica de LSE/LIE — a view SQL não duplica esse conhecimento.
 * `teor_betume` é especial: limites relativos ao teor_alvo do lote (±0,3%),
 * resolvido via query auxiliar de `projeto_dosagem`.
 *
 * RLS: a view e a tabela `ensaio` filtram por tenant+obra automaticamente.
 * Não há auth aqui — o caller (page.tsx) já validou `requireActiveObra`.
 */

// ----------------------------------------------------------------------------
// Tipos
// ----------------------------------------------------------------------------

/** KPI CEP agregado mensal para um parâmetro (chip no dashboard). */
export interface CepKpiParametro {
  /** Chave canônica do parâmetro FP (ex.: "grau_compactacao"). */
  parametro: ParametroFPChave;
  /** Rótulo pt-BR (ex.: "Grau de compactação"). */
  label: string;
  /** Média no período. null quando sem amostras. */
  media: number | null;
  /** Desvio-padrão amostral no período. null quando <2 amostras. */
  desvio: number | null;
  /** Cpk calculado. null quando σ=0, limites ausentes, ou sem amostras. */
  cpk: number | null;
  /** Número de amostras no período. */
  n: number;
}

/** Ponto individual na série temporal do gráfico Shewhart. */
export interface CepPonto {
  /** Data ISO da medição (ensaio.data). */
  data: string;
  /** Valor medido (extraído de resultado.valor). */
  valor: number;
  /** True quando viola WE Rule 1 (além de ±3σ). */
  foraControle: boolean;
  /** Índice cronológico (0-based). */
  indice: number;
  /** Ficha de ensaio de origem (id), quando o ensaio nasceu de uma ficha. */
  fichaId: string | null;
  /** Código exibível da ficha de origem (reserva: código interno). */
  fichaCodigo: string | null;
}

/** Dados completos para renderizar um gráfico Shewhart de um parâmetro. */
export interface CepSeriesData {
  parametro: ParametroFPChave;
  label: string;
  /** Unidade do parâmetro (ex.: "%"), para os eixos e rótulos. */
  unidade: string;
  /** Pontos ordenados cronologicamente. */
  pontos: CepPonto[];
  /** Média do processo (linha central). */
  media: number;
  /** Desvio-padrão amostral. */
  desvio: number;
  /** Limites de controle 3σ (UCL/LCL). */
  ucl: number;
  lcl: number;
  /** Especificação (LSE/LIE/target) para zona de spec no gráfico. */
  spec: Especificacao;
  /** Número de amostras. */
  n: number;
}

// ----------------------------------------------------------------------------
// Helpers internos
// ----------------------------------------------------------------------------

/**
 * Resolve os limites de especificação (LSE/LIE/target) para um parâmetro,
 * consultando o catálogo canônico `PARAMETROS_FP`.
 *
 * **teor_betume** é especial: limites relativos ao teor_alvo do lote (±0,3%,
 * regra do teor de ligante). O `teorAlvo` deve ser fornecido pelo caller (média dos
 * lotes da obra). Outros parâmetros usam limites absolutos do catálogo.
 */
function resolverSpec(
  parametro: ParametroFPChave,
  teorAlvo?: number | null
): Especificacao {
  const spec = getParametroFP(parametro);
  if (!spec) return { lse: null, lie: null, target: null };

  if (parametro === "teor_betume") {
    // Sem teor alvo não há especificação: nada de limites em torno de zero.
    if (teorAlvo == null || !Number.isFinite(teorAlvo)) return { lse: null, lie: null, target: null };
    return { lse: teorAlvo + 0.3, lie: teorAlvo - 0.3, target: teorAlvo };
  }

  // GC: target = ponto médio da faixa (se ambos limites existem).
  const target = spec.lse !== null && spec.lie !== null ? (spec.lse + spec.lie) / 2 : null;
  return { lse: spec.lse, lie: spec.lie, target };
}

/**
 * Ficha de origem do ensaio, vinda da junção `ficha:ficha_en_saio(...)` (lista de 0 ou 1, ou objeto).
 * Código exibível primeiro; o código interno só como reserva; sem ficha: nulos.
 */
function fichaDeOrigem(bruto: unknown): { id: string | null; codigo: string | null } {
  const f = (Array.isArray(bruto) ? bruto[0] : bruto) as
    | { id?: string; codigo_exibicao?: string | null; unique_id?: string | null }
    | null
    | undefined;
  if (!f || typeof f !== "object") return { id: null, codigo: null };
  return { id: f.id ?? null, codigo: f.codigo_exibicao || f.unique_id || null };
}

/**
 * Busca o teor_ligante_alvo médio dos lotes usinagem da obra (via
 * projeto_dosagem). Usado para resolver limites de teor_betume quando não há
 * um lote específico (KPI agregado mensal).
 *
 * Retorna null quando a obra não tem lotes com teor alvo definido.
 */
async function fetchTeorAlvoMedioObra(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  obraId: string
): Promise<number | null> {
  const { data, error } = await supabase
    .from("lote_usinagem")
    .select("dosagem:projeto_dosagem(teor_ligante_alvo)")
    // T-250 fatia 4a: lote antigo da obra + lote novo das usinas que atendem a obra.
    .or(await filtroLotesDaObra(supabase, obraId))
    .not("dosagem", "is", null);

  if (error || !data || data.length === 0) return null;

  // O select com relação retorna `dosagem` como array (FK 1:1 do supabase-js
  // vem como array de 1 elemento ou vazio). Tratamos ambos os formatos.
  const teores = data
    .map((r: { dosagem?: unknown }) => {
      const d = r.dosagem;
      if (Array.isArray(d)) {
        const first = d[0] as { teor_ligante_alvo?: number } | undefined;
        return first?.teor_ligante_alvo != null
          ? Number(first.teor_ligante_alvo)
          : null;
      }
      if (d && typeof d === "object") {
        const obj = d as { teor_ligante_alvo?: number };
        return obj.teor_ligante_alvo != null
          ? Number(obj.teor_ligante_alvo)
          : null;
      }
      return null;
    })
    .filter((t): t is number => t !== null && isFinite(t));

  if (teores.length === 0) return null;
  return teores.reduce((a, b) => a + b, 0) / teores.length;
}

// ----------------------------------------------------------------------------
// API pública
// ----------------------------------------------------------------------------

/**
 * Lê os KPIs CEP agregados (μ/σ/Cpk) por parâmetro para uma obra e mês.
 *
 * Consulta `vw_kpi_cep` (view SQL agrega ensaios). Para cada parâmetro
 * retornado, resolve os limites do catálogo `PARAMETROS_FP` e computa Cpk.
 *
 * Retorna array (um item por parâmetro ativo que tenha dados no mês).
 * Para teor_betume, resolve teor_alvo médio da obra (limites relativos).
 *
 * @param obraId obra ativa.
 * @param anoMes { ano, mes } — default mês atual (UTC).
 */
export async function getCepKpi(
  obraId: string,
  anoMes?: { ano: number; mes: number }
): Promise<CepKpiParametro[]> {
  const now = new Date();
  const ano = anoMes?.ano ?? now.getUTCFullYear();
  const mes = anoMes?.mes ?? now.getUTCMonth() + 1;
  const inicioMes = `${ano}-${String(mes).padStart(2, "0")}-01`;

  const supabase = await createServerClient();

  // Teor alvo médio da obra (para resolver limites teor_betume).
  const teorAlvoMedio = await fetchTeorAlvoMedioObra(supabase, obraId);

  const { data, error } = await supabase
    .from("vw_kpi_cep")
    .select("parametro, media, desvio, n_amostras")
    .eq("obra_id", obraId)
    .eq("mes", inicioMes);

  if (error) {
    logger.warn({ err: error }, "[cep.getCepKpi] vw_kpi_cep");
    return [];
  }
  if (!data || data.length === 0) return [];

  const resultado: CepKpiParametro[] = [];
  for (const row of data) {
    const parametro = row.parametro as ParametroFPChave;
    const spec = getParametroFP(parametro);
    if (!spec) continue; // parâmetro fora do catálogo (futuro)

    const media = row.media;
    const desvio = row.desvio;
    const n = row.n_amostras ?? 0;

    // σ vem null da view quando n < 2 (stddev_samp de 1 amostra = null).
    const specResolved = resolverSpec(parametro, teorAlvoMedio);
    const cpk =
      media !== null && desvio !== null
        ? calcularCpk(media, desvio, specResolved.lse, specResolved.lie)
        : null;

    resultado.push({
      parametro,
      label: spec.label,
      media,
      desvio,
      cpk,
      n,
    });
  }

  return resultado;
}

/**
 * Lê a série temporal de medições individuais de um parâmetro para o gráfico
 * Shewhart. Cada ponto = um ensaio com valor numérico.
 *
 * Filtra `ensaio` pelo(s) tipo(s) mapeados ao parâmetro (via catálogo),
 * extrai `resultado.valor` numérico, ordena por `data asc`, limita a 100
 * pontos (janela de leitura recente). Marca NC via WE Rule 1 (±3σ).
 *
 * Para teor_betume, resolve teor_alvo médio da obra (limites relativos).
 *
 * @returns null quando há <2 pontos (dados insuficientes para CEP).
 */
export async function getCepSeries(
  obraId: string,
  parametro: ParametroFPChave
): Promise<CepSeriesData | null> {
  const spec = getParametroFP(parametro);
  if (!spec) return null;

  const supabase = await createServerClient();

  // Teor alvo para teor_betume (limites relativos).
  const teorAlvoMedio =
    parametro === "teor_betume"
      ? await fetchTeorAlvoMedioObra(supabase, obraId)
      : null;

  // Busca ensaios do(s) tipo(s) mapeados ao parâmetro.
  const tipos = spec.tipos_enSAio;
  const { data, error } = await supabase
    .from("ensaio")
    .select("id, data, resultado, ficha:ficha_en_saio(id, codigo_exibicao, unique_id)")
    .eq("obra_id", obraId)
    .in("tipo", tipos)
    // Os 100 MAIS RECENTES (desc + limit); o id desempata datas iguais. Abaixo volta a ordem crescente.
    .order("data", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);

  if (error) {
    logger.warn({ err: error }, "[cep.getCepSeries] ensaio");
    return null;
  }

  // Ordem cronológica crescente, estável: data, depois id.
  const quando = (v: unknown) => (v instanceof Date ? v.getTime() : new Date(String(v)).getTime());
  const linhas = [...(data ?? [])].sort(
    (a, b) => quando(a.data) - quando(b.data) || String(a.id ?? "").localeCompare(String(b.id ?? ""))
  );

  // Extrai valores numéricos de resultado.valor (JSONB).
  const valores: number[] = [];
  const datas: string[] = [];
  const fichas: { id: string | null; codigo: string | null }[] = [];
  for (const row of linhas) {
    const raw = row.resultado?.valor;
    if (raw == null) continue;
    const num = typeof raw === "number" ? raw : Number(raw);
    if (isFinite(num)) {
      valores.push(num);
      // A API de dados devolve texto; a conexão do dono devolve Date. Aqui vira sempre texto ISO.
      const quando: unknown = row.data;
      datas.push(quando instanceof Date ? quando.toISOString() : String(quando));
      fichas.push(fichaDeOrigem((row as { ficha?: unknown }).ficha));
    }
  }

  if (valores.length < MIN_AMOSTRAS_CEP) return null;

  // Estatística (μ/σ) — mesmo cálculo da view, em TS para a série.
  const media = valores.reduce((a, b) => a + b, 0) / valores.length;
  const somaQuadrados = valores.reduce((acc, x) => acc + (x - media) ** 2, 0);
  const desvio = Math.sqrt(somaQuadrados / (valores.length - 1));

  const lc = limitesControle(media, desvio);
  const pontosMarcados: PontoSerie[] = detectarPontosFora(valores, lc.ucl, lc.lcl);
  const specResolved = resolverSpec(parametro, teorAlvoMedio);

  const pontos: CepPonto[] = pontosMarcados.map((p) => ({
    data: datas[p.indice],
    valor: p.valor,
    foraControle: p.foraControle,
    indice: p.indice,
    fichaId: fichas[p.indice].id,
    fichaCodigo: fichas[p.indice].codigo,
  }));

  return {
    parametro,
    label: spec.label,
    unidade: spec.unidade,
    pontos,
    media,
    desvio,
    ucl: lc.ucl,
    lcl: lc.lcl,
    spec: specResolved,
    n: valores.length,
  };
}

/**
 * Lista os parâmetros CEP ativos em Wave 1 (que têm ensaio catalogado para
 * alimentá-los). Usado pela UI para montar o seletor de parâmetro do gráfico.
 */
export function parametrosCepAtivos(): readonly { chave: ParametroFPChave; label: string }[] {
  return PARAMETROS_FP.filter((p) => p.ativo_wave1).map((p) => ({
    chave: p.chave,
    label: p.label,
  }));
}
