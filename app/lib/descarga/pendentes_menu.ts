import "server-only";

import { podeGerirAplicacao } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Selo do menu lateral (0204): cadastros manuais de aplicação esperando decisão, só da obra aberta e só para quem decide
 * (`podeGerirAplicacao`; sem isso nem consulta). A RLS de `aplicacao_pendente` já limita o gestor às da obra dele.
 * Qualquer falha devolve 0: o menu aparece sem selo.
 */
export async function contarPendentesDoMenu(obraId: string | null): Promise<number> {
  if (!obraId) return 0;
  try {
    if (!(await podeGerirAplicacao(obraId))) return 0;
    const supabase = await createServerClient();
    const { count, error } = await supabase
      .from("aplicacao_pendente")
      .select("id", { count: "exact", head: true })
      .eq("obra_id", obraId)
      .eq("status", "pendente");
    if (error) {
      logger.warn({ err: error }, "[descarga.contarPendentesDoMenu]");
      return 0;
    }
    return count ?? 0;
  } catch (err) {
    logger.warn({ err }, "[descarga.contarPendentesDoMenu]");
    return 0;
  }
}
