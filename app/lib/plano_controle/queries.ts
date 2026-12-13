import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import type { PlanoControleRow } from "./schema";

/**
 * Lista as regras PCT visíveis ao caller — RLS já filtra por tenant +
 * `user_has_obra` (ver migration 0034). Inclui defaults do tenant
 * (`obra_id = null`) e overrides de obra, sem mesclar: a UI decide como
 * agrupar/mostrar a cascata.
 */
export async function listPlanoControle(): Promise<PlanoControleRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("plano_controle_tecnologico")
    .select(
      "id, obra_id, fe_code, quantidade_fixa, frequencia_valor, frequencia_unidade, contrato_ref"
    )
    .order("fe_code", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[plano_controle.listPlanoControle]");
    return [];
  }
  return (data ?? []) as unknown as PlanoControleRow[];
}

/**
 * Resolve a regra EFETIVA por `fe_code` para uma obra — cascata tenant→obra
 * (Fase 3, gatilho de amostragem): override da obra vence quando existe,
 * senão usa o default do tenant (`obra_id = null`). RLS já filtra o que o
 * caller enxerga; aqui só decide qual das 2 linhas "ganha" por fe_code.
 */
export async function listPlanoControleEfetivo(obraId: string): Promise<PlanoControleRow[]> {
  const todos = await listPlanoControle();
  const porFeCode = new Map<string, PlanoControleRow>();
  // Defaults primeiro, depois overrides da obra — override sobrescreve no Map.
  for (const p of todos) {
    if (p.obra_id === null) porFeCode.set(p.fe_code, p);
  }
  for (const p of todos) {
    if (p.obra_id === obraId) porFeCode.set(p.fe_code, p);
  }
  return [...porFeCode.values()];
}

export interface ObraOption {
  id: string;
  nome: string;
}

/** Obras visíveis ao caller — para o seletor de escopo do override. */
export async function listObrasParaPlanoControle(): Promise<ObraOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .select("id, nome")
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[plano_controle.listObrasParaPlanoControle]");
    return [];
  }
  return (data ?? []) as unknown as ObraOption[];
}
