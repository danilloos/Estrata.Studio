/**
 * Serviço calculaFP — integra ensaios do lote ao motor FP (T-32).
 *
 * Fluxo:
 *   1. Busca lote (`getLoteById`) — RLS filtra por obra.
 *   2. Busca ensaios vinculados (`listEnsaiosByLote` ref_tipo='lote').
 *   3. Resolve o cenário contratual do lote → parâmetros FP aplicáveis.
 *   4. Para cada parâmetro ativo Wave 1 com dados: monta `ParametroInput`
 *      (LSE/LIE do catálogo + amostras dos ensaios).
 *   5. Chama `calcularFatorLote()` do motor.
 *   6. Retorna `{ fp, status, parametroLimitante, resultados, paramsComDados,
 *      paramsSemDados }`.
 *
 * **Cálculo parcial (Wave 1):** IRI e segurança não têm FEs catalogadas —
 * ficam em `paramsSemDados` (informativo). O FP é calculado só com os
 * parâmetros que têm amostras (granul/teor/GC).
 *
 * **Granulometria multi-peneira:** o motor FP consome sub-amostras por
 * peneira. Em Wave 1, cada ensaio `tipo=granulometria` carrega 1 valor em
 * `resultado.valor` (não array de peneiras). O `calculaFP` trata cada ensaio
 * como uma "peneira" (nome genérico) — o NQR adotado é a média. Quando a
 * FE20 granulometria multi-peneira for totalmente integrada (catálogo ficha
 * com `table_9peneiras`), o mapeamento será enriquecido.
 *
 * Fonte: critério de aplicação do Fator de Pagamento (regra do contrato).
 */

import { calcularFatorLote, type ParametroInput, type ResultadoLote } from "@/lib/domain/fator-pagamento/lookup";
import { getLoteById, updateLoteFP } from "@/lib/lote/detalhe/queries";
import { listEnsaiosByLote } from "@/lib/ensaio/queries";
import type { EnsaioListRow } from "@/lib/ensaio/schema";
import {
  getParametroFP,
  parametroFromTipoEnsaio,
  type ParametroFPChave,
} from "@/lib/domain/ciclo_vida_pavimento/parametros_fp";
import {
  parametrosDoCenario,
  type CenarioContratual,
} from "@/lib/domain/ciclo_vida_pavimento/cenario_contratual";

// ----------------------------------------------------------------------------
// Tipos do resultado
// ----------------------------------------------------------------------------

/**
 * Parâmetro FP que entrou no cálculo (tinha ensaios vinculados).
 */
export interface ParametroComDados {
  chave: ParametroFPChave;
  label: string;
  /** Número de amostras (ensaios) usadas no cálculo. */
  n: number;
  /** Valores das amostras. */
  valores: number[];
  /** LSE/LIE usados. */
  lse: number | null;
  lie: number | null;
}

/**
 * Resultado completo do `calculaFP`.
 */
export interface ResultadoCalculaFP {
  /** FP final (0.900–1.000), ou `null` se não houver dados suficientes. */
  fp: number | null;
  /** Status derivado. `null` quando fp é null. */
  status: ResultadoLote["status"] | null;
  /** Parâmetro que determinou o FP (min dos parciais). `null` quando fp null. */
  parametroLimitante: string | null;
  /** Detalhamento por parâmetro (do motor). */
  resultados: ResultadoLote["resultados"] | null;
  /** Versão do algoritmo (norma/revisão/data das tabelas DNIT). */
  versaoAlgoritmo: string | null;
  /** Parâmetros que entraram no cálculo (tinham dados). */
  paramsComDados: ParametroComDados[];
  /**
   * Parâmetros do cenário contratual que NÃO entraram no cálculo por falta de
   * dados (FE não catalogada Wave 1 ou sem ensaios vinculados).
   */
  paramsSemDados: readonly ParametroFPChave[];
  /** Cenário contratual aplicado. */
  cenario: CenarioContratual;
  /** Número total de ensaios vinculados ao lote. */
  totalEnsaios: number;
}

// ----------------------------------------------------------------------------
// Serviço principal
// ----------------------------------------------------------------------------

/**
 * Calcula o Fator de Pagamento de um lote.
 *
 * @param obraId  Obra ativa (cookie) — passada para getLoteById/listEnsaiosByLote (RLS).
 * @param loteId  UUID do lote-usinagem.
 * @returns       Resultado do cálculo, ou objeto com `fp=null` quando não há
 *                dados suficientes (lote sem ensaios vinculados).
 *
 * **T-32 (2026-08-09).**
 */
export async function calculaFP(
  obraId: string,
  loteId: string
): Promise<ResultadoCalculaFP> {
  const lote = await getLoteById(loteId, obraId);
  if (!lote) {
    return resultadoVazio("usinagem_aplicacao", 0);
  }

  const ensaios = await listEnsaiosByLote(obraId, loteId);
  const cenario = lote.cenario_contratual ?? "usinagem_aplicacao";
  const paramsCenario = parametrosDoCenario(cenario);

  // Agrupa valores de ensaios por parâmetro FP.
  // Cada ensaio cujo `tipo` mapeia para um parâmetro do cenário alimenta esse parâmetro.
  const valoresPorParam = new Map<ParametroFPChave, number[]>();
  for (const ensaio of ensaios) {
    const paramChave = parametroFromTipoEnsaio(ensaio.tipo);
    if (!paramChave) continue;
    if (!paramsCenario.includes(paramChave)) continue;
    // Só valores numéricos entram no cálculo estatístico.
    const valor = typeof ensaio.resultado_valor === "number"
      ? ensaio.resultado_valor
      : null;
    if (valor === null || !Number.isFinite(valor)) continue;

    const arr = valoresPorParam.get(paramChave) ?? [];
    arr.push(valor);
    valoresPorParam.set(paramChave, arr);
  }

  const paramsComDados: ParametroComDados[] = [];
  const paramsSemDados: ParametroFPChave[] = [];

  for (const chave of paramsCenario) {
    const spec = getParametroFP(chave);
    if (!spec) continue;

    const valores = valoresPorParam.get(chave);
    if (!valores || valores.length === 0) {
      paramsSemDados.push(chave);
      continue;
    }

    // Resolve LSE/LIE — teor_betume é relativo ao teor alvo (±0,3%).
    let lse = spec.lse;
    let lie = spec.lie;
    if (chave === "teor_betume") {
      const teorAlvo = lote.teor_ligante_alvo;
      lse = teorAlvo + 0.3;
      lie = teorAlvo - 0.3;
    }

    paramsComDados.push({
      chave,
      label: spec.label,
      n: valores.length,
      valores,
      lse,
      lie,
    });
  }

  // Sem parâmetros com dados → não há FP para calcular.
  if (paramsComDados.length === 0) {
    return resultadoVazio(cenario, ensaios.length);
  }

  // Monta ParametroInput[] para o motor.
  const inputs: ParametroInput[] = paramsComDados.map((p) => {
    const spec = getParametroFP(p.chave)!;
    if (p.chave === "granulometria") {
      // Granulometria: cada amostra vira uma "peneira" (nome genérico).
      // O motor calcula NQR por peneira e adota a média.
      // Quando FE20 multi-peneira for integrada, isto será enriquecido.
      return {
        parametro: "granulometria",
        LSE: p.lse,
        LIE: p.lie,
        peneiras: p.valores.map((v, i) => ({
          nome: `amostra_${i + 1}`,
          valores: [v],
        })),
      };
    }
    return {
      parametro: p.chave,
      LSE: p.lse,
      LIE: p.lie,
      valores: p.valores,
    };
  });

  // Chama o motor.
  const resultadoLote = calcularFatorLote({ parametros: inputs });

  return {
    fp: resultadoLote.fatorFinal,
    status: resultadoLote.status,
    parametroLimitante: resultadoLote.parametroLimitante,
    resultados: resultadoLote.resultados,
    versaoAlgoritmo: resultadoLote.versaoAlgoritmo,
    paramsComDados,
    paramsSemDados,
    cenario,
    totalEnsaios: ensaios.length,
  };
}

// ----------------------------------------------------------------------------
// Recálculo + persistência (cola calculaFP → updateLoteFP)
// ----------------------------------------------------------------------------

/**
 * Recalcula o FP do lote e persiste o resultado em `lote_usinagem`.
 *
 * Este é o elo que fecha o circuito do FP (T-32): o motor `calculaFP` e a
 * persistência `updateLoteFP` já existiam, mas nada os conectava — por isso
 * `fp_calculado` ficava sempre `null` e a view `vw_kpi_fp_medio` retornava
 * 0 linhas. Esta função é chamada automaticamente sempre que ensaios
 * vinculados ao lote são criados/editados/removidos (hook na server action
 * de ensaio).
 *
 * `fp=null` (lote sem ensaios suficientes para nenhum parâmetro do cenário)
 * zera o FP persistido — comportamento desejado quando ensaios são removidos.
 *
 * A **liberação do lote** permanece uma decisão manual do gestor (gate
 * separado); o FP é um campo derivado, não um gate de status.
 *
 * @param obraId  Obra ativa (cookie) — passada adiante (RLS).
 * @param loteId  UUID do lote-usinagem.
 * @returns       `{ ok: true }` em sucesso (inclui persistência de `fp=null`),
 *                ou `{ ok: false, error }` se a persistência falhar.
 *
 * **T-32 (2026-08-09).**
 */
export async function recalcularFpLote(
  obraId: string,
  loteId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const resultado = await calculaFP(obraId, loteId);

  return updateLoteFP(loteId, obraId, {
    fp: resultado.fp,
    status: resultado.status,
    parametroLimitante: resultado.parametroLimitante,
  });
}

// ----------------------------------------------------------------------------
// Helper
// ----------------------------------------------------------------------------

function resultadoVazio(
  cenario: CenarioContratual,
  totalEnsaios: number
): ResultadoCalculaFP {
  return {
    fp: null,
    status: null,
    parametroLimitante: null,
    resultados: null,
    versaoAlgoritmo: null,
    paramsComDados: [],
    paramsSemDados: parametrosDoCenario(cenario),
    cenario,
    totalEnsaios,
  };
}
