import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import type { FichaAssinaturaRow, SituacaoAssinatura } from "./assinatura";

/** Situação da assinatura para quem está na tela. `null` = não deu para ler: nunca vira "sem assinatura". */
export async function situacaoDaAssinatura(fichaId: string): Promise<SituacaoAssinatura | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("ficha_assinatura_situacao", { p_ficha: fichaId });
  if (error) logger.warn({ err: error }, "[ficha.situacaoDaAssinatura]");
  return error ? null : ((data as SituacaoAssinatura | null) ?? null);
}

/** Assinaturas da ficha, inclusive as anuladas, em ordem de data. A RLS decide quem lê. Falha: lista vazia, sem lançar. */
export async function listAssinaturasByFichaId(fichaId: string): Promise<FichaAssinaturaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_assinatura")
    .select("id, assinado_nome, funcao, laboratorio_nome, assinado_em, anulada_em")
    .eq("ficha_id", fichaId)
    .order("assinado_em", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[ficha.listAssinaturasByFichaId]");
    return [];
  }
  return (data ?? []) as unknown as FichaAssinaturaRow[];
}
