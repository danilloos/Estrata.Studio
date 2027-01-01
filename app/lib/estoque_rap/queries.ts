import "server-only";

import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type { EstoqueRapRow, AjusteRapInsertPayload } from "./schema";

/** Saldo corrente de RAP por usina da obra — `vw_estoque_rap_saldo`. */
export async function listEstoqueRap(obraId: string): Promise<EstoqueRapRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("vw_estoque_rap_saldo")
    .select("usina_id, usina_nome, saldo_t, estimado")
    .eq("obra_id", obraId)
    .order("usina_nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[estoque_rap.listEstoqueRap]");
    return [];
  }

  return (data ?? []).map((row) => ({
    usina_id: row.usina_id as string,
    usina_nome: row.usina_nome as string,
    saldo_t: Number(row.saldo_t),
    estimado: row.estimado === true,
  }));
}


const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — só admin do tenant ou gestor de obra podem lançar ajuste de estoque.",
  padrao: "Falha ao salvar o ajuste. Tente novamente; se persistir, contate o suporte.",
};

/** Lança um ajuste no ledger `rap_ajuste_estoque` (delta assinado). */
export async function createAjusteRap(
  payload: AjusteRapInsertPayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return {
      error:
        "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.",
    };
  }

  const { data, error } = await supabase
    .from("rap_ajuste_estoque")
    .insert({
      tenant_id: tenantId,
      obra_id: payload.obra_id,
      usina_id: payload.usina_id,
      quantidade_t: payload.quantidade_t,
      motivo: payload.motivo,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[estoque_rap.createAjusteRap]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }

  return { id: data.id };
}
