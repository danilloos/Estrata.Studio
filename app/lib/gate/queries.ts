import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type { GateCode, GateEfetivo, GateRegraRow } from "./schema";
import { GATE_REGRA_INPUT_SCHEMA, resolverGateEfetivo } from "./schema";

/**
 * Queries de gates configuráveis (P4). Cascata tenant→obra espelhando
 * `lib/fe_habilitada/queries.ts`.
 */


export async function listGateRegras(): Promise<GateRegraRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("gate_regra")
    .select("id, tenant_id, obra_id, gate_code, exige_gestor, exige_justificativa, criado_em, atualizado_em")
    .order("gate_code", { ascending: true })
    .order("obra_id", { ascending: false, nullsFirst: true });
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[gate.listGateRegras]");
    return [];
  }
  return data as unknown as GateRegraRow[];
}

/**
 * Gate EFETIVO pra uma obra (override da obra > default do tenant >
 * hardcoded do domínio). Consumido pelos status.ts / actions dos 4
 * domínios antes de finalizar uma transição.
 */
export async function getGateEfetivo(
  obraId: string | null,
  gateCode: GateCode
): Promise<GateEfetivo> {
  const rows = await listGateRegras();
  return resolverGateEfetivo(gateCode, rows, obraId);
}

export type GateWriteResult =
  | { ok: true; id: string }
  | { ok: false; error: string };

/**
 * Upsert de gate por escopo (obraId null = default do tenant).
 * Select-then-branch com filtro condicional — `.is()` do postgrest só
 * aceita `boolean | null` em runtime, nunca um UUID.
 */
export async function salvarGateRegra(
  args: { obraId: string | null; gateCode: string; exigeGestor: boolean; exigeJustificativa: boolean }
): Promise<GateWriteResult> {
  const parsed = GATE_REGRA_INPUT_SCHEMA.safeParse(args);
  if (!parsed.success) {
    return { ok: false, error: "Código de gate inválido." };
  }
  const { obraId, gateCode, exigeGestor, exigeJustificativa } = parsed.data;

  const user = await requireUser();
  const supabase = await createServerClient();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Sessão não confirmada. Atualize a página." };
  }

  let existeQuery = supabase
    .from("gate_regra")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("gate_code", gateCode);
  existeQuery =
    obraId === null ? existeQuery.is("obra_id", null) : existeQuery.eq("obra_id", obraId);
  const { data: existente } = await existeQuery.maybeSingle();

  const payload = {
    tenant_id: tenantId,
    obra_id: obraId,
    gate_code: gateCode,
    exige_gestor: exigeGestor,
    exige_justificativa: exigeJustificativa,
    criado_por: user.id,
  };

  if (existente) {
    const { error } = await supabase
      .from("gate_regra")
      .update({ exige_gestor: exigeGestor, exige_justificativa: exigeJustificativa })
      .eq("id", existente.id as string);
    if (error) {
      logger.warn({ err: error }, "[gate.salvarGateRegra.update]");
      return { ok: false, error: "Falha ao atualizar o gate." };
    }
    return { ok: true, id: existente.id as string };
  }

  const { data, error } = await supabase
    .from("gate_regra")
    .insert(payload)
    .select("id")
    .single();
  if (error) {
    logger.warn({ err: error }, "[gate.salvarGateRegra.insert]");
    return { ok: false, error: "Falha ao salvar o gate." };
  }
  return { ok: true, id: data.id as string };
}

export async function removerGateRegra(id: string): Promise<GateWriteResult> {
  const supabase = await createServerClient();
  const { error } = await supabase.from("gate_regra").delete().eq("id", id);
  if (error) {
    logger.warn({ err: error }, "[gate.removerGateRegra]");
    return { ok: false, error: "Falha ao remover o gate." };
  }
  return { ok: true, id };
}
