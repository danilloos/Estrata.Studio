import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import type { EixoLinha } from "./schema";

export type ListaEixos = { ok: true; eixos: EixoLinha[] } | { ok: false };

/** Eixos da concessão, na ordem do código. A RLS decide o que o usuário vê. */
export async function listarEixos(projetoId: string): Promise<ListaEixos> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("eixo")
    .select("id, codigo, rodovia, uf, tipo, sentido, cenario, vig_ini, vig_fim, eixo_snv(count)")
    .eq("projeto_id", projetoId)
    .order("codigo");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[cadastro.listarEixos]");
    return { ok: false };
  }
  const eixos = (data as unknown as (Omit<EixoLinha, "partes"> & { eixo_snv: { count: number }[] | null })[]).map(
    ({ eixo_snv, ...resto }) => ({ ...resto, partes: eixo_snv?.[0]?.count ?? 0 })
  );
  // Em uso primeiro, encerrados no fim; dentro de cada grupo segue a ordem do código (a ordenação é estável).
  eixos.sort((a, b) => Number(a.vig_fim !== null) - Number(b.vig_fim !== null));
  return { ok: true, eixos };
}

/** Data (ISO) da virada de eixo dos últimos 30 dias da concessão, ou null. Só alimenta um aviso: falha vira null. */
export async function viradaVigenteEm(projetoId: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("eixo_virada_vigente", { p_projeto: projetoId });
  if (error) {
    logger.warn({ err: error }, "[cadastro.viradaVigenteEm]");
    return null;
  }
  const linha = (data as { virada_em: string }[] | null)?.[0];
  return linha?.virada_em ?? null;
}
