import "server-only";
import { cache } from "react";
import type { CadastroPendente } from "@/lib/domain/cadastro_pendente";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Cadastros que travam o trabalho de quem está na sessão (0260), na obra pedida. Sem obra: a pessoa do laboratório,
 * nas concessões dela. `null` = não deu para ler: nunca vira "nada falta".
 */
export const cadastrosPendentes = cache(async (obraId: string | null): Promise<CadastroPendente[] | null> => {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("cadastros_pendentes", { p_obra: obraId });
  if (error) logger.warn({ err: error }, "[cadastro.cadastrosPendentes]");
  return error ? null : ((data ?? []) as CadastroPendente[]);
});
