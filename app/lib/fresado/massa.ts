import "server-only";
import type { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import type { MassaFresado, OrigemMassa } from "./medida";

/** Massa em toneladas de cada lançamento em vigor (`vw_rap_massa`, 0265). Cancelado não aparece no mapa. */
export async function buscarMassas(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  tipo: "fresagem" | "transferencia",
  ids: string[]
): Promise<Map<string, MassaFresado>> {
  const { data, error } = await supabase
    .from("vw_rap_massa")
    .select("id, massa_t, densidade_t_m3, origem")
    .eq("tipo", tipo)
    .in("id", ids);
  if (error) logger.warn({ err: error }, "[fresado.buscarMassas]");
  return new Map(
    (data ?? []).map((r) => [
      r.id as string,
      {
        massa_t: Number(r.massa_t),
        densidade: r.densidade_t_m3 === null ? null : Number(r.densidade_t_m3),
        origem: r.origem as OrigemMassa,
      },
    ])
  );
}
