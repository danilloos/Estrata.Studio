import "server-only";

import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import {
  APLICACAO_STATUS_BI,
  LOTE_STATUS_BI,
  agregarPorMes,
  agregarRelatorioCap,
  type BiMensalRow,
  type RelatorioCapMensalRow,
} from "./schema";
import { inicioDoMesLocal } from "@/lib/domain/format";
import { filtroLotesDaObra, volumeNaObra } from "@/lib/lote/escopo";

/**
 * Queries server-only do BI (T-102) — padrão espelhado em `lib/home/queries.ts`:
 * Promise.all, agregação TS pura e zero-safe em erro (nunca lança; o gráfico
 * mostra o mês zerado em vez de quebrar a tela /usinas).
 */

/** ISO date (yyyy-mm-dd) do 1º dia do mês `mesesAtras` — helper local-date (sem UTC drift). */
function inicioDoMesAtras(mesesAtras: number): string {
  return inicioDoMesLocal(mesesAtras);
}

/**
 * Série mensal (últimos `meses` meses, fechando no corrente) de CBUQ
 * produzida (lotes usinados) × aplicada (aplicações de campo), em toneladas,
 * escopo da obra ativa.
 *
 * Filtro conservador de status (decisão T-102): produzida exclui `rascunho`;
 * aplicada exclui `rascunho`/`rejeitada` e soft-deletes (`excluido_em`,
 * mesmo filtro de `getHomeCadeia`).
 */
export async function getProducaoAplicacaoMensal(obraId: string, meses = 12): Promise<BiMensalRow[]> {
  const supabase = await createServerClient();
  // Janela: 1º dia do mês mais antigo da janela até o 1º dia do próximo mês.
  const inicio = inicioDoMesAtras(meses - 1);
  const fim = inicioDoMesAtras(-1);

  const [
    { data: lotes, error: lotesErr },
    { data: aplicacoes, error: aplicErr },
  ] = await Promise.all([
    supabase
      .from("lote_usinagem")
      .select("id, obra_id, data_usinagem, quantidade_usinada_t")
      // T-250 fatia 4a: lote antigo da obra + lote novo das usinas que atendem a obra.
      .or(await filtroLotesDaObra(supabase, obraId))
      .gte("data_usinagem", inicio)
      .lt("data_usinagem", fim)
      .in("status", [...LOTE_STATUS_BI]),
    supabase
      .from("aplicacao_cbuq")
      .select("data_aplicacao, quantidade_t")
      .eq("obra_id", obraId)
      .gte("data_aplicacao", inicio)
      .lt("data_aplicacao", fim)
      .is("excluido_em", null)
      .in("status", [...APLICACAO_STATUS_BI]),
  ]);

  if (lotesErr) logger.warn({ err: lotesErr }, "[bi.getProducaoAplicacaoMensal.lotes]");
  if (aplicErr) logger.warn({ err: aplicErr }, "[bi.getProducaoAplicacaoMensal.aplicacoes]");

  // DECISÃO-80: o lote da usina conta, nesta obra, só as saídas com destino = a obra.
  type LinhaLote = { id: string; obra_id: string | null; data_usinagem: string; quantidade_usinada_t: number | string | null };
  const lotesObra = await volumeNaObra(supabase, obraId, (lotes ?? []) as LinhaLote[]);
  return agregarPorMes(lotesObra, aplicacoes ?? [], meses);
}

/**
 * Relatório CAP recebido × consumido × medido, por período/fornecedor (T-109
 * — PDF ENG PAV §1.6), últimos `meses` meses, escopo da obra ativa.
 *
 * Recebido vem de `nota_fiscal` (quebrado por fornecedor); consumido teórico
 * e medido vêm de `lote_usinagem` + `projeto_dosagem` — mesma fórmula de
 * `vw_estoque_ligante_saldo` (0036), só trocando `teor_ligante_alvo` (dosagem)
 * por `teor_ligante_aferido` (lote) para a coluna medida.
 */
export async function getRelatorioCapMensal(
  obraId: string,
  meses = 12
): Promise<RelatorioCapMensalRow[]> {
  const supabase = await createServerClient();
  const inicio = inicioDoMesAtras(meses - 1);
  const fim = inicioDoMesAtras(-1);

  const [
    { data: nfes, error: nfesErr },
    { data: lotes, error: lotesErr },
  ] = await Promise.all([
    supabase
      .from("nota_fiscal")
      .select("data_nf, quantidade_t, fornecedor:fornecedor(nome)")
      .eq("obra_id", obraId)
      .gte("data_nf", inicio)
      .lt("data_nf", fim),
    supabase
      .from("lote_usinagem")
      .select("id, obra_id, data_usinagem, quantidade_usinada_t, teor_ligante_aferido, dosagem:projeto_dosagem(teor_ligante_alvo)")
      .or(await filtroLotesDaObra(supabase, obraId))
      .gte("data_usinagem", inicio)
      .lt("data_usinagem", fim)
      .in("status", [...LOTE_STATUS_BI]),
  ]);

  if (nfesErr) logger.warn({ err: nfesErr }, "[bi.getRelatorioCapMensal.nfes]");
  if (lotesErr) logger.warn({ err: lotesErr }, "[bi.getRelatorioCapMensal.lotes]");

  const nfeRows = (nfes ?? []).map((raw) => {
    const row = raw as unknown as Record<string, unknown>;
    return {
      data_nf: row.data_nf as string,
      quantidade_t: row.quantidade_t as number | string | null,
      fornecedor_nome: (row.fornecedor as { nome: string } | null)?.nome ?? null,
    };
  });
  // DECISÃO-80: o lote da usina conta, nesta obra, só as saídas com destino = a obra.
  type LinhaLote = { id: string; obra_id: string | null; quantidade_usinada_t: number | string | null };
  const lotesObra = await volumeNaObra(supabase, obraId, (lotes ?? []) as unknown as LinhaLote[]);
  const loteRows = lotesObra.map((raw) => {
    const row = raw as unknown as Record<string, unknown>;
    return {
      data_usinagem: row.data_usinagem as string,
      quantidade_usinada_t: row.quantidade_usinada_t as number | string | null,
      teor_ligante_aferido: row.teor_ligante_aferido as number | string | null,
      teor_ligante_alvo:
        (row.dosagem as { teor_ligante_alvo: number | string | null } | null)
          ?.teor_ligante_alvo ?? null,
    };
  });

  return agregarRelatorioCap(nfeRows, loteRows, meses);
}
