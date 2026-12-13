"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { planoControleFormSchema } from "./schema";


import { erroDeCampo } from "@/lib/form/field-errors";
/**
 * T-73 — escrita do PCT.
 *
 * Diferente de `lib/admin/actions.ts`, aqui a RLS (`pct_write`, migration
 * 0034) já é a fronteira de autorização completa — não há grant column-level
 * bloqueando `is_tenant_admin`/`tenant_id` como em `app_user` (T-74). Por
 * isso o client normal (sujeito a RLS) basta; erro de permissão vira 42501
 * do Postgres, tratado como mensagem genérica abaixo.
 */

export interface PlanoControleActionState {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}


export async function salvarPlanoControleAction(
  input: unknown
): Promise<PlanoControleActionState> {
  const parsed = planoControleFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<PlanoControleActionState>(parsed.error);

  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };

  // Sem ON CONFLICT: o índice único de escopo (migration 0034) é uma
  // expressão (`coalesce(obra_id, sentinela)`), não uma constraint simples
  // que o upsert do PostgREST consiga inferir via lista de colunas — resolve
  // manualmente (select do id existente no mesmo escopo, depois update ou
  // insert).
  let existente = supabase
    .from("plano_controle_tecnologico")
    .select("id")
    .eq("fe_code", parsed.data.fe_code);
  existente =
    parsed.data.obra_id === null
      ? existente.is("obra_id", null)
      : existente.eq("obra_id", parsed.data.obra_id);
  const { data: linhaExistente } = await existente.maybeSingle();

  const payload = {
    tenant_id: tenantId,
    obra_id: parsed.data.obra_id,
    fe_code: parsed.data.fe_code,
    quantidade_fixa: parsed.data.quantidade_fixa,
    frequencia_valor: parsed.data.frequencia_valor,
    frequencia_unidade: parsed.data.frequencia_unidade,
    contrato_ref: parsed.data.contrato_ref,
    criado_por: user.id,
  };

  const { error } = linhaExistente
    ? await supabase
        .from("plano_controle_tecnologico")
        .update(payload)
        .eq("id", linhaExistente.id)
    : await supabase.from("plano_controle_tecnologico").insert(payload);

  if (error) {
    logger.error({ err: error }, "[plano_controle.salvarPlanoControleAction]");
    if (error.code === "42501") {
      return { ok: false, error: "Sem permissão para editar esta regra." };
    }
    return { ok: false, error: "Falha ao salvar a regra. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/plano-controle");
  return { ok: true };
}

export async function removerPlanoControleAction(
  id: string
): Promise<PlanoControleActionState> {
  await requireUser();
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("plano_controle_tecnologico")
    .delete()
    .eq("id", id);

  if (error) {
    logger.error({ err: error }, "[plano_controle.removerPlanoControleAction]");
    return { ok: false, error: "Falha ao remover a regra. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/plano-controle");
  return { ok: true };
}
