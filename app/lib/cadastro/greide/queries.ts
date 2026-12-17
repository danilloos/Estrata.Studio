import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import type { PivLinha } from "./schema";

export type ListaPivs = { ok: true; pivs: PivLinha[] } | { ok: false };

/** PIVs do eixo, por trecho SNV e na ordem do km SNV. A RLS decide o que o usuário vê. */
export async function listarPivs(eixoId: string): Promise<ListaPivs> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("eixo_greide_piv")
    .select(
      "id, trecho_snv, km_piv, cota_piv, rampa_entrada_pct, rampa_saida_pct, comp_curva_m, km_pcv, km_ptv, tipo_curva, valor_k, cenario, vig_ini, vig_fim"
    )
    .eq("eixo_id", eixoId)
    .order("trecho_snv")
    .order("km_piv");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[cadastro.listarPivs]");
    return { ok: false };
  }
  return { ok: true, pivs: data as unknown as PivLinha[] };
}
