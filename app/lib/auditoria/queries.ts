import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import type { AuditoriaRow } from "@/lib/admin/schema";

/**
 * Restauro de versões — infra genérica (2026-08-21).
 *
 * `AuditoriaRow` é o tipo compartilhado com a trilha de auditoria de
 * `/admin/auditoria` (`lib/admin/schema.ts`) — mesma linha, dois
 * consumidores (painel admin de leitura, painéis operacionais de restauro).
 */

/**
 * Últimas versões restauráveis de um registro (janela = `tenant.
 * max_versoes_restauraveis`, default 2) — alimenta `HistoricoVersoes`.
 *
 * Só UPDATE entra na janela (mesma regra do RPC `restaurar_versao`) — o
 * INSERT inicial não é uma "versão anterior" restaurável.
 */
export async function listVersoesRestauraveis(
  entidadeTipo: string,
  entidadeId: string
): Promise<AuditoriaRow[]> {
  const supabase = await createServerClient();

  const { data: tenant } = await supabase
    .from("tenant")
    .select("max_versoes_restauraveis")
    .maybeSingle();
  const max = (tenant?.max_versoes_restauraveis as number | undefined) ?? 2;

  const { data, error } = await supabase
    .from("auditoria")
    .select(
      "id, ts, acao, entidade_tipo, entidade_id, user_id, antes, depois, capturado_lat, capturado_lng"
    )
    .eq("entidade_tipo", entidadeTipo)
    .eq("entidade_id", entidadeId)
    .eq("acao", "UPDATE")
    .order("ts", { ascending: false })
    .limit(max);

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[auditoria.listVersoesRestauraveis]");
    return [];
  }

  const ids = [...new Set(data.map((l) => l.user_id).filter(Boolean))];
  const autores = new Map<string, string>();
  if (ids.length > 0) {
    const { data: users } = await supabase
      .from("app_user")
      .select("id, nome, email")
      .in("id", ids as string[]);
    for (const u of users ?? []) {
      autores.set(u.id as string, (u.nome as string) ?? (u.email as string));
    }
  }

  return data.map((l) => ({
    ...(l as unknown as Omit<AuditoriaRow, "autor_nome">),
    autor_nome: l.user_id ? autores.get(l.user_id as string) ?? null : null,
  }));
}
