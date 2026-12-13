import "server-only";

import { logger } from "@/lib/logger";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { hojeLocal } from "@/lib/domain/format";
import type { HabilitacaoFormValues, HabilitacaoRow } from "./habilitacao_schema";

/**
 * Habilitação de empreiteira em obra (T-250.2e, DECISÃO-75): CRUD de
 * `obra_empreiteira` pela RLS `oe_manage` (admin do cliente ou gestor da obra).
 * Encerrar grava o fim = hoje; nunca apaga (o histórico fica).
 */

const MSG_SESSAO = "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.";
const MSG_RLS = "Só o administrador do cliente ou gestor da obra pode habilitar empreiteira.";
const MSG: MensagensErroBanco = {
  duplicado: "Esta empreiteira já está habilitada nesta obra; edite a vigência.",
  rls: MSG_RLS,
  referencia: "Obra ou empreiteira inválida.",
  checagem: "Confira as datas da vigência.",
  sessao: MSG_SESSAO,
  padrao: "Falha ao salvar a habilitação.",
};

export async function listHabilitacoes(empreiteiraId: string): Promise<HabilitacaoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra_empreiteira")
    .select("id, obra_id, contrato_numero, data_inicio, data_fim, ativa, excluido_em, obra:obra_id(nome, codigo)")
    .eq("empreiteira_id", empreiteiraId)
    .is("excluido_em", null)
    .order("data_inicio", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[empreiteira.listHabilitacoes]");
    return [];
  }
  type Bruto = Omit<HabilitacaoRow, "obra_nome"> & { obra: { nome: string } | null };
  return ((data ?? []) as unknown as Bruto[]).map((r) => ({
    id: r.id,
    obra_id: r.obra_id,
    obra_nome: r.obra?.nome ?? "—",
    contrato_numero: r.contrato_numero,
    data_inicio: r.data_inicio,
    data_fim: r.data_fim,
    ativa: r.ativa,
    excluido_em: r.excluido_em,
  }));
}

export interface HabilitacaoBasica {
  id: string;
  obra_id: string;
  empreiteira_id: string;
  data_inicio: string | null;
  data_fim: string | null;
  ativa: boolean;
}

/** Habilitação por id (a RLS esconde a de outro cliente ou de obra sem acesso). */
export async function getHabilitacao(id: string): Promise<HabilitacaoBasica | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra_empreiteira")
    .select("id, obra_id, empreiteira_id, data_inicio, data_fim, ativa")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[empreiteira.getHabilitacao]");
    return null;
  }
  return (data as HabilitacaoBasica | null) ?? null;
}

export async function habilitarEmpreiteira(
  empreiteiraId: string,
  values: HabilitacaoFormValues
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { error: MSG_SESSAO };

  const { data, error } = await supabase
    .from("obra_empreiteira")
    .insert({
      tenant_id: tenantId,
      obra_id: values.obra_id,
      empreiteira_id: empreiteiraId,
      contrato_numero: values.contrato_numero ?? null,
      data_inicio: values.data_inicio,
      data_fim: values.data_fim ?? null,
      ativa: true,
      criado_por: user.id,
    })
    .select("id")
    .single();
  if (error) {
    logger.warn({ err: error }, "[empreiteira.habilitarEmpreiteira]");
    return { error: mensagemErroBanco(error, MSG) };
  }
  return { id: (data as { id: string }).id };
}

/** Edita a vigência (e o contrato) de uma habilitação existente; reativa se estava encerrada. */
export async function atualizarHabilitacao(
  id: string,
  values: HabilitacaoFormValues
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra_empreiteira")
    .update({
      contrato_numero: values.contrato_numero ?? null,
      data_inicio: values.data_inicio,
      data_fim: values.data_fim ?? null,
      ativa: true,
    })
    .eq("id", id)
    .select("id");
  if (error) {
    logger.warn({ err: error }, "[empreiteira.atualizarHabilitacao]");
    return { ok: false, error: mensagemErroBanco(error, MSG) };
  }
  if (!data || data.length === 0) return { ok: false, error: MSG_RLS };
  return { ok: true };
}

/**
 * Encerra a habilitação JÁ: fim = hoje (data de Brasília, como o banco) e
 * `ativa = false` (situação "Encerrada"; a vigência por data sozinha valeria
 * até o fim do dia). Se ela ainda não começou, fim < início seria inválido:
 * nesse caso só é desativada. Não apaga.
 */
export async function encerrarHabilitacao(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const atual = await getHabilitacao(id);
  if (!atual) return { ok: false, error: MSG_RLS };
  const hoje = hojeLocal();
  const campos = atual.data_inicio && atual.data_inicio > hoje ? { ativa: false } : { data_fim: hoje, ativa: false };

  const supabase = await createServerClient();
  const { data, error } = await supabase.from("obra_empreiteira").update(campos).eq("id", id).select("id");
  if (error) {
    logger.warn({ err: error }, "[empreiteira.encerrarHabilitacao]");
    return { ok: false, error: mensagemErroBanco(error, MSG) };
  }
  if (!data || data.length === 0) return { ok: false, error: MSG_RLS };
  return { ok: true };
}
