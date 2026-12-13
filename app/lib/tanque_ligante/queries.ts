import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type {
  TanqueLiganteInsertPayload,
  TanqueLiganteRow,
  TanqueOption,
} from "./schema";

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — só admin do tenant ou gestor de obra podem gerenciar tanques.",
  duplicado: "Já existe um tanque com este código nesta usina.",
  padrao: "Falha ao salvar o tanque. Tente novamente; se persistir, contate o suporte.",
};

/** Tanques (+ saldo/nível calculados) de uma usina — `vw_estoque_tanque_saldo`. */
export async function listTanquesByUsina(usinaId: string): Promise<TanqueLiganteRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("vw_estoque_tanque_saldo")
    .select(
      "tanque_id, usina_id, usina_nome, codigo, ligante_id, ligante_nome, ligante_codigo, capacidade_m3, densidade_estoque_kgm3, ativo, saldo_t, nivel_m3"
    )
    .eq("usina_id", usinaId)
    .order("codigo", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[tanque_ligante.listTanquesByUsina]");
    return [];
  }

  return (data ?? []).map((row) => ({
    tanque_id: row.tanque_id as string,
    usina_id: row.usina_id as string,
    usina_nome: row.usina_nome as string,
    codigo: row.codigo as string,
    ligante_id: row.ligante_id as string,
    ligante_nome: row.ligante_nome as string,
    ligante_codigo: row.ligante_codigo as string,
    capacidade_m3: Number(row.capacidade_m3),
    densidade_estoque_kgm3:
      row.densidade_estoque_kgm3 === null ? null : Number(row.densidade_estoque_kgm3),
    ativo: row.ativo as boolean,
    saldo_t: Number(row.saldo_t),
    nivel_m3: row.nivel_m3 === null ? null : Number(row.nivel_m3),
  }));
}

/**
 * Tanques ATIVOS de uma obra inteira, pro `<select>` de destino em NF-e —
 * NF-e não é lançada dentro do drill-down de uma usina, então o filtro por
 * usina/ligante escolhidos no form acontece client-side (options já vêm com
 * `usina_id`/`ligante_id` pra isso).
 */
export async function listTanquesForSelect(obraId: string): Promise<TanqueOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tanque_ligante")
    .select("id, codigo, usina_id, ligante_id")
    .eq("obra_id", obraId)
    .eq("ativo", true)
    .order("codigo", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[tanque_ligante.listTanquesForSelect]");
    return [];
  }

  return (data ?? []) as unknown as TanqueOption[];
}

export async function createTanqueLigante(
  payload: TanqueLiganteInsertPayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("tanque_ligante")
    .insert({
      tenant_id: tenantId,
      obra_id: payload.obra_id,
      usina_id: payload.usina_id,
      ligante_id: payload.ligante_id,
      codigo: payload.codigo,
      capacidade_m3: payload.capacidade_m3,
      densidade_estoque_kgm3: payload.densidade_estoque_kgm3,
      observacao: payload.observacao,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[tanque_ligante.createTanqueLigante]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: data.id as string };
}

/** Desativa um tanque (soft — histórico de NF-e/ajustes não some). */
export async function desativarTanqueLigante(
  tanqueId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("tanque_ligante")
    .update({ ativo: false })
    .eq("id", tanqueId);

  if (error) {
    logger.warn({ err: error }, "[tanque_ligante.desativarTanqueLigante]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}
