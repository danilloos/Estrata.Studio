import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { LISTAGEM_PAGE_SIZE, rangeForPage } from "@/lib/domain/pagination";
import type { GeoCaptura } from "@/lib/hooks/useGeoCaptura";
import { buildGeoAuditPayload } from "@/lib/domain/geo_audit";
import { buscarMassas } from "@/lib/fresado/massa";
import { quantidadeDaLinha } from "@/lib/fresado/medida";
import type { TransferenciaRapInsertPayload, TransferenciaRapRow } from "./schema";


const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — verifique se você tem acesso a esta obra.",
  checagem: "O banco recusou a transferência: a pilha de origem pode ter sido cancelada. Atualize a página.",
  padrao: "Falha ao salvar a transferência. Tente novamente; se persistir, contate o suporte.",
};

/** Cria transferência de RAP — mesmo padrão de `createFresagem` (server-only, geo-auditoria). */
export async function createTransferenciaRap(
  payload: TransferenciaRapInsertPayload,
  geo: GeoCaptura | null
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("transferencia_rap")
    .insert({
      tenant_id: tenantId,
      criado_por: user.id,
      ...payload,
      ...buildGeoAuditPayload(geo),
    })
    .select("id")
    .single();

  if (error || !data?.id) {
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: data.id as string };
}

/**
 * Lista transferências de RAP da obra ativa — join client-side de pilha
 * origem + usina destino (mesma estratégia 2-3 queries + Map de `listFresagens`).
 */
export async function listTransferenciasRap(
  obraId: string,
  params: { page?: number } = {}
): Promise<{ rows: TransferenciaRapRow[]; total: number }> {
  const supabase = await createServerClient();

  // T-49: paginação server-side (padrão `listLotes`). `transferencia_rap` é
  // transacional — 1 linha por caminhão movido — e era das listagens que mais
  // cresciam sem teto. As 2 queries de hidratação abaixo pegam carona: partem
  // dos ids da página, não da obra inteira.
  let query = supabase
    .from("transferencia_rap")
    .select(
      "id, data, hora, medida, massa_t, volume_m3, cancelado_em, cancelamento_motivo, criado_por, placa_caminhao, observacao, criado_em, pilha_origem_id, usina_destino_id",
      { count: "exact" }
    )
    .eq("obra_id", obraId)
    .order("data", { ascending: false });

  if (params.page !== undefined) {
    const { from, to } = rangeForPage(params.page, LISTAGEM_PAGE_SIZE);
    query = query.range(from, to);
  }

  const { data: rows, error, count } = await query;

  if (error || !rows) {
    if (error) logger.warn({ err: error }, "[transferencia_rap.listTransferenciasRap]");
    return { rows: [], total: 0 };
  }
  if (rows.length === 0) return { rows: [], total: count ?? 0 };

  const pilhaIds = [...new Set(rows.map((r) => r.pilha_origem_id))] as string[];
  const usinaIds = [...new Set(rows.map((r) => r.usina_destino_id))] as string[];

  const [{ data: pilhas }, { data: usinas }, massas] = await Promise.all([
    supabase.from("estoque_pilha").select("id, nome").in("id", pilhaIds),
    supabase.from("usina").select("id, nome").in("id", usinaIds),
    buscarMassas(supabase, "transferencia", rows.map((r) => r.id as string)),
  ]);

  const pilhaMap = new Map((pilhas ?? []).map((p) => [p.id as string, p.nome as string]));
  const usinaMap = new Map((usinas ?? []).map((u) => [u.id as string, u.nome as string]));

  const mapped = rows.map((r) => ({
    id: r.id as string,
    data: r.data as string,
    hora: (r.hora as string | null) ?? null,
    pilha_origem_nome: pilhaMap.get(r.pilha_origem_id as string) ?? "—",
    usina_destino_nome: usinaMap.get(r.usina_destino_id as string) ?? "—",
    ...quantidadeDaLinha(r),
    massa: massas.get(r.id as string) ?? null,
    cancelado_em: r.cancelado_em as string | null,
    cancelamento_motivo: r.cancelamento_motivo as string | null,
    criado_por: r.criado_por as string | null,
    placa_caminhao: r.placa_caminhao as string,
    observacao: r.observacao as string | null,
    criado_em: r.criado_em as string,
  }));

  return { rows: mapped, total: count ?? mapped.length };
}
