import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { ehSoLaboratorio, requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { listFeCodes } from "@/lib/domain/ficha_catalogo";
import type { FeHabilitadaRow } from "./schema";
import { FE_HABILITADA_INPUT_SCHEMA, resolverFeHabilitada } from "./schema";

/**
 * Queries de habilitação de FE por obra (P3). Cascata tenant→obra
 * espelhando `lib/limite_aceite/queries.ts`.
 */


export async function listFeHabilitadas(): Promise<FeHabilitadaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("fe_habilitada")
    .select("id, tenant_id, obra_id, fe_code, habilitada, criado_em, atualizado_em")
    .order("fe_code", { ascending: true })
    .order("obra_id", { ascending: false, nullsFirst: true });
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[fe_habilitada.listFeHabilitadas]");
    return [];
  }
  return data as unknown as FeHabilitadaRow[];
}

/** Laboratório (0227): habilitação só da concessão dele, pela visão mínima (o banco filtra). */
async function listFeHabilitadasLaboratorio(): Promise<FeHabilitadaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("vw_laboratorio_fe_habilitada").select("obra_id, fe_code, habilitada");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[fe_habilitada.listFeHabilitadasLaboratorio]");
    return [];
  }
  return data as unknown as FeHabilitadaRow[];
}

/**
 * FE_CODES habilitados pra uma obra (override da obra > default do
 * tenant > habilitada, opt-out). Consumido por `/fichas/nova` pra
 * filtrar as opções do wizard.
 */
export async function listFeCodesHabilitadas(obraId: string | null): Promise<string[]> {
  return (await listFeCodesHabilitadasPorObra([obraId]))[String(obraId)] ?? [];
}

/**
 * Mesma regra de `listFeCodesHabilitadas`, para várias obras com uma só leitura (DECISÃO-374: a tela de nova ficha do
 * laboratório troca de obra no navegador). Chave = id da obra.
 */
export async function listFeCodesHabilitadasPorObra(obraIds: readonly (string | null)[]): Promise<Record<string, string[]>> {
  if (obraIds.length === 0) return {};
  const rows = (await ehSoLaboratorio()) ? await listFeHabilitadasLaboratorio() : await listFeHabilitadas();
  const codes = listFeCodes();
  return Object.fromEntries(
    obraIds.map((obraId) => [String(obraId), codes.filter((code) => resolverFeHabilitada(code, rows, obraId))])
  );
}

export type FeHabilitadaWriteResult =
  | { ok: true; id: string }
  | { ok: false; error: string };

/**
 * Upsert de habilitação por escopo (obraId null = default do tenant).
 * Select-then-branch — mesma técnica da 0034/0044, mas com filtro
 * condicional explícito: `.is()` do postgrest só aceita `boolean | null`
 * em runtime, nunca um UUID. O `limite_aceite` usava `.is("obra_id", obraId)`
 * incondicional e por isso deixava o limite por obra criável mas não
 * editável — corrigido no T-134 (2026-09-04) com este mesmo ternário. Não
 * repetir o padrão antigo.
 */
export async function salvarFeHabilitada(
  args: { obraId: string | null; feCode: string; habilitada: boolean }
): Promise<FeHabilitadaWriteResult> {
  const parsed = FE_HABILITADA_INPUT_SCHEMA.safeParse(args);
  if (!parsed.success) {
    return { ok: false, error: "Código de FE inválido." };
  }
  const { obraId, feCode, habilitada } = parsed.data;

  const user = await requireUser();
  const supabase = await createServerClient();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Sessão não confirmada. Atualize a página." };
  }

  let existeQuery = supabase
    .from("fe_habilitada")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("fe_code", feCode);
  existeQuery =
    obraId === null ? existeQuery.is("obra_id", null) : existeQuery.eq("obra_id", obraId);
  const { data: existente } = await existeQuery.maybeSingle();

  const payload = {
    tenant_id: tenantId,
    obra_id: obraId,
    fe_code: feCode,
    habilitada,
    criado_por: user.id,
  };

  if (existente) {
    const { error } = await supabase
      .from("fe_habilitada")
      .update({ habilitada })
      .eq("id", existente.id as string);
    if (error) {
      logger.warn({ err: error }, "[fe_habilitada.salvarFeHabilitada.update]");
      return { ok: false, error: "Falha ao atualizar a habilitação." };
    }
    return { ok: true, id: existente.id as string };
  }

  const { data, error } = await supabase
    .from("fe_habilitada")
    .insert(payload)
    .select("id")
    .single();
  if (error) {
    logger.warn({ err: error }, "[fe_habilitada.salvarFeHabilitada.insert]");
    return { ok: false, error: "Falha ao salvar a habilitação." };
  }
  return { ok: true, id: data.id as string };
}

export async function removerFeHabilitada(id: string): Promise<FeHabilitadaWriteResult> {
  const supabase = await createServerClient();
  const { error } = await supabase.from("fe_habilitada").delete().eq("id", id);
  if (error) {
    logger.warn({ err: error }, "[fe_habilitada.removerFeHabilitada]");
    return { ok: false, error: "Falha ao remover a habilitação." };
  }
  return { ok: true, id };
}
