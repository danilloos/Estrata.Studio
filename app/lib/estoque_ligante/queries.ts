import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import type { EstoqueLiganteRow, AjusteEstoqueInsertPayload } from "./schema";


const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — só admin do tenant ou gestor de obra podem lançar ajuste de estoque.",
  padrao: "Falha ao salvar o ajuste. Tente novamente; se persistir, contate o suporte.",
};

/** Saldo corrente por (usina, ligante) da obra ativa — `vw_estoque_ligante_saldo`. */
export async function listEstoqueLigante(obraId: string): Promise<EstoqueLiganteRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("vw_estoque_ligante_saldo")
    .select("usina_id, usina_nome, ligante_id, ligante_nome, ligante_codigo, saldo_t")
    .eq("obra_id", obraId)
    .order("usina_nome", { ascending: true })
    .order("ligante_codigo", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[estoque_ligante.listEstoqueLigante]");
    return [];
  }

  return (data ?? []).map((row) => ({
    usina_id: row.usina_id as string,
    usina_nome: row.usina_nome as string,
    ligante_id: row.ligante_id as string,
    ligante_nome: row.ligante_nome as string,
    ligante_codigo: row.ligante_codigo as string,
    saldo_t: Number(row.saldo_t),
  }));
}

export async function createAjusteEstoque(
  payload: AjusteEstoqueInsertPayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("ligante_ajuste_estoque")
    .insert({
      tenant_id: tenantId,
      obra_id: payload.obra_id,
      usina_id: payload.usina_id,
      ligante_id: payload.ligante_id,
      tanque_id: payload.tanque_id,
      quantidade_t: payload.quantidade_t,
      motivo: payload.motivo,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[estoque_ligante.createAjusteEstoque]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: data.id as string };
}
