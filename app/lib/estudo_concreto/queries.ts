/**
 * Queries do Estudo de Concreto (T-71). Escopo por PROJETO, RLS
 * `user_has_project` — mig 0028. Espelha lib/estudo_solo/queries.ts.
 */

import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser, getActiveObraContext } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type {
  EstudoConcretoListRow,
  EstudoConcretoDetalheRow,
  EstudoConcretoFormValues,
} from "./schema";


export async function listEstudosConcreto(): Promise<EstudoConcretoListRow[]> {
  const supabase = await createServerClient();
  const { projetoId } = await getActiveObraContext();
  if (!projetoId) return [];

  const { data, error } = await supabase
    .from("estudo_concreto")
    .select("id, numero, tipo_concreto, fck_alvo_mpa, fctm_alvo_mpa, ativo")
    .eq("project_id", projetoId)
    .order("numero", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[estudo_concreto.listEstudosConcreto]");
    return [];
  }
  return (data ?? []) as unknown as EstudoConcretoListRow[];
}

export async function getEstudoConcretoById(
  id: string
): Promise<EstudoConcretoDetalheRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("estudo_concreto")
    .select(
      "id, numero, tipo_concreto, fck_alvo_mpa, fctm_alvo_mpa, consumo_cimento_alvo_kgm3, abatimento_alvo_mm, relacao_agua_cimento_alvo, observacao, ativo, criado_em"
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[estudo_concreto.getEstudoConcretoById]");
    return null;
  }
  return data as unknown as EstudoConcretoDetalheRow;
}

export async function createEstudoConcreto(
  values: EstudoConcretoFormValues
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  const { projetoId } = await getActiveObraContext();
  if (!tenantId || !projetoId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("estudo_concreto")
    .insert({
      tenant_id: tenantId,
      project_id: projetoId,
      numero: values.numero,
      tipo_concreto: values.tipo_concreto ?? null,
      fck_alvo_mpa: values.fck_alvo_mpa,
      fctm_alvo_mpa: values.fctm_alvo_mpa,
      consumo_cimento_alvo_kgm3: values.consumo_cimento_alvo_kgm3,
      abatimento_alvo_mm: values.abatimento_alvo_mm,
      relacao_agua_cimento_alvo: values.relacao_agua_cimento_alvo,
      observacao: values.observacao ?? null,
      ativo: values.ativo,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[estudo_concreto.createEstudoConcreto]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: data.id };
}

export async function updateEstudoConcreto(
  id: string,
  values: EstudoConcretoFormValues
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const { error } = await supabase
    .from("estudo_concreto")
    .update({
      numero: values.numero,
      tipo_concreto: values.tipo_concreto ?? null,
      fck_alvo_mpa: values.fck_alvo_mpa,
      fctm_alvo_mpa: values.fctm_alvo_mpa,
      consumo_cimento_alvo_kgm3: values.consumo_cimento_alvo_kgm3,
      abatimento_alvo_mm: values.abatimento_alvo_mm,
      relacao_agua_cimento_alvo: values.relacao_agua_cimento_alvo,
      observacao: values.observacao ?? null,
      ativo: values.ativo,
    })
    .eq("id", id);

  if (error) {
    logger.warn({ err: error }, "[estudo_concreto.updateEstudoConcreto]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}

export interface EstudoSelectOption {
  id: string;
  nome: string;
  codigo?: string | null;
}

/** T-71: opções pra ref_tipo='estudo_concreto' em EnsaioFormPanel. */
export async function listEstudosConcretoForEnsaioSelect(): Promise<EstudoSelectOption[]> {
  const rows = await listEstudosConcreto();
  return rows
    .filter((r) => r.ativo)
    .map((r) => ({
      id: r.id,
      nome: `${r.tipo_concreto ?? "Traço"}${r.fck_alvo_mpa !== null ? ` · fck ${r.fck_alvo_mpa}MPa` : ""}`,
      codigo: r.numero,
    }));
}

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado neste projeto.",
  duplicado: "Já existe um estudo com este número nesta concessão.",
  padrao: "Falha ao salvar estudo de concreto.",
};
