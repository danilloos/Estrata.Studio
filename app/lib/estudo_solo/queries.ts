/**
 * Queries do Estudo de Solo (T-71). Escopo por PROJETO (concessão), RLS
 * `user_has_project` — mig 0028. Espelha padrão de lib/laboratorio/queries.ts.
 */

import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser, getActiveObraContext } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type {
  EstudoSoloListRow,
  EstudoSoloDetalheRow,
  EstudoSoloFormValues,
} from "./schema";


export async function listEstudosSolo(): Promise<EstudoSoloListRow[]> {
  const supabase = await createServerClient();
  const { projetoId } = await getActiveObraContext();
  if (!projetoId) return [];

  const { data, error } = await supabase
    .from("estudo_solo")
    .select("id, numero, tipo_fonte, nome_fonte, isc_alvo, ativo")
    .eq("project_id", projetoId)
    .order("numero", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[estudo_solo.listEstudosSolo]");
    return [];
  }
  return (data ?? []) as unknown as EstudoSoloListRow[];
}

export async function getEstudoSoloById(id: string): Promise<EstudoSoloDetalheRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("estudo_solo")
    .select(
      "id, numero, tipo_fonte, nome_fonte, material_tipo, jazida_id, isc_alvo, teor_umidade_otima_alvo, densidade_maxima_seca_alvo, expansao_max_alvo, observacao, ativo, criado_em"
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[estudo_solo.getEstudoSoloById]");
    return null;
  }
  return data as unknown as EstudoSoloDetalheRow;
}

export async function createEstudoSolo(
  values: EstudoSoloFormValues
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  const { projetoId } = await getActiveObraContext();
  if (!tenantId || !projetoId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("estudo_solo")
    .insert({
      tenant_id: tenantId,
      project_id: projetoId,
      numero: values.numero,
      tipo_fonte: values.tipo_fonte,
      nome_fonte: values.nome_fonte,
      jazida_id: values.jazida_id ?? null,
      material_tipo: values.material_tipo ?? null,
      isc_alvo: values.isc_alvo,
      teor_umidade_otima_alvo: values.teor_umidade_otima_alvo,
      densidade_maxima_seca_alvo: values.densidade_maxima_seca_alvo,
      expansao_max_alvo: values.expansao_max_alvo,
      observacao: values.observacao ?? null,
      ativo: values.ativo,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[estudo_solo.createEstudoSolo]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: data.id };
}

export async function updateEstudoSolo(
  id: string,
  values: EstudoSoloFormValues
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const { error } = await supabase
    .from("estudo_solo")
    .update({
      numero: values.numero,
      tipo_fonte: values.tipo_fonte,
      nome_fonte: values.nome_fonte,
      jazida_id: values.jazida_id ?? null,
      material_tipo: values.material_tipo ?? null,
      isc_alvo: values.isc_alvo,
      teor_umidade_otima_alvo: values.teor_umidade_otima_alvo,
      densidade_maxima_seca_alvo: values.densidade_maxima_seca_alvo,
      expansao_max_alvo: values.expansao_max_alvo,
      observacao: values.observacao ?? null,
      ativo: values.ativo,
    })
    .eq("id", id);

  if (error) {
    logger.warn({ err: error }, "[estudo_solo.updateEstudoSolo]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}

export interface EstudoSelectOption {
  id: string;
  nome: string;
  codigo?: string | null;
}

/** T-71: opções pra ref_tipo='estudo_solo' em EnsaioFormPanel. */
export async function listEstudosSoloForEnsaioSelect(): Promise<EstudoSelectOption[]> {
  const rows = await listEstudosSolo();
  return rows
    .filter((r) => r.ativo)
    .map((r) => ({
      id: r.id,
      nome: `${r.nome_fonte}${r.isc_alvo !== null ? ` · ISC alvo ${r.isc_alvo}%` : ""}`,
      codigo: r.numero,
    }));
}

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado neste projeto.",
  duplicado: "Já existe um estudo com este número nesta concessão.",
  padrao: "Falha ao salvar estudo de solo.",
};
