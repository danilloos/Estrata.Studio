import "server-only";

import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import type { GuardaCarga } from "./guarda_carga";

/** Prazo do cliente em que o usuário está. Nulo: a leitura falhou (diferente de `anos` nulo, que é "não definido"). */
export async function getGuardaCarga(): Promise<GuardaCarga | null> {
  const supabase = await createServerClient();
  const { data: cliente } = await supabase.rpc("current_tenant_id");
  const { data, error } = await supabase
    .from("tenant")
    .select("guarda_carga_anos, guarda_carga_desde")
    .eq("id", cliente)
    .maybeSingle();
  if (error || !data) {
    logger.warn({ err: error }, "[lgpd] getGuardaCarga");
    return null;
  }
  return { anos: data.guarda_carga_anos as number | null, desde: data.guarda_carga_desde as string | null };
}

/** Saídas de carga que já passaram do prazo e ainda têm localização. Nulo: a contagem falhou. */
export async function contarSaidasVencidas(anos: number, agora: Date = new Date()): Promise<number | null> {
  const corte = new Date(agora);
  corte.setUTCFullYear(corte.getUTCFullYear() - anos);
  const supabase = await createServerClient();
  const { data: cliente } = await supabase.rpc("current_tenant_id");
  const { count, error } = await supabase
    .from("saida_carga")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", cliente)
    .is("anonimizada_em", null)
    .lt("data_hora", corte.toISOString());
  if (error) {
    logger.warn({ err: error }, "[lgpd] contarSaidasVencidas");
    return null;
  }
  return count;
}
