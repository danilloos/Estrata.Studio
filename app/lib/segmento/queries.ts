import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { isSegmentoTipoPista, type SegmentoRow } from "./schema";

/**
 * Queries server-only para Segmento (Fase 7, 2026-08-25).
 *
 * Padrão espelhado em `lib/trecho/aplicacao/queries.ts` / `lib/admin/queries.ts`:
 * RLS filtra por tenant+obra; retorna [] em falha — nunca lança.
 */

/** Lista segmentos da obra, ordenados por trecho e km_num_inicial. */
export async function listSegmentosByObra(obraId: string): Promise<SegmentoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("segmento")
    .select(
      `
      id, trecho_id, ordem, km_ref_inicial, km_num_inicial, km_ref_final, km_num_final,
      tipo_pista, previsao_duplicacao, marginal_sul_existe, marginal_norte_existe,
      previsao_marginal_sul, previsao_marginal_norte, criado_em
      `
    )
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .order("trecho_id", { ascending: true })
    .order("km_num_inicial", { ascending: true, nullsFirst: false });

  if (error) {
    logger.warn({ err: error }, "[segmento.listSegmentosByObra]");
    return [];
  }

  return (data ?? [])
    .map(normalizeSegmentoRow)
    .filter((r): r is SegmentoRow => r !== null);
}

function normalizeSegmentoRow(row: unknown): SegmentoRow | null {
  const r = row as Record<string, unknown>;
  const tipoPistaRaw = r.tipo_pista as string;
  if (!isSegmentoTipoPista(tipoPistaRaw)) return null;

  return {
    id: r.id as string,
    trecho_id: r.trecho_id as string,
    ordem: Number(r.ordem),
    km_ref_inicial: r.km_ref_inicial as string,
    km_num_inicial:
      r.km_num_inicial === null || r.km_num_inicial === undefined
        ? null
        : Number(r.km_num_inicial),
    km_ref_final: r.km_ref_final as string,
    km_num_final:
      r.km_num_final === null || r.km_num_final === undefined
        ? null
        : Number(r.km_num_final),
    tipo_pista: tipoPistaRaw,
    previsao_duplicacao: Boolean(r.previsao_duplicacao),
    marginal_sul_existe: Boolean(r.marginal_sul_existe),
    marginal_norte_existe: Boolean(r.marginal_norte_existe),
    previsao_marginal_sul: Boolean(r.previsao_marginal_sul),
    previsao_marginal_norte: Boolean(r.previsao_marginal_norte),
    criado_em: r.criado_em as string,
  };
}
