import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import type {
  LiganteCatalogoRow,
  LiganteCategoria,
  MaterialPetreoCategoria,
  MaterialPetreoRow,
} from "./schema";
import { isLiganteCategoria, isMaterialPetreoCategoria } from "./schema";

/**
 * Queries dos catálogos canônicos (T-91) — leitura livre pra qualquer
 * autenticado (RLS `ligante_read`/`material_petreo_padrao_read`); escrita
 * fica em `actions.ts` (platform_admin only, via `createAdminClient`).
 */

export async function listLigantesCatalogo(): Promise<LiganteCatalogoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ligante")
    .select(
      "id, codigo, nome, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em"
    )
    .order("categoria", { ascending: true })
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[insumo.listLigantesCatalogo]");
    return [];
  }
  return (data ?? []).map(normalizeLigante);
}

export async function listMateriaisPetreos(): Promise<MaterialPetreoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("material_petreo_padrao")
    .select(
      "id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em"
    )
    .order("categoria", { ascending: true })
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[insumo.listMateriaisPetreos]");
    return [];
  }
  return (data ?? []).map(normalizeMaterialPetreo);
}

// ----------------------------------------------------------------------------
// Normalização — mesmo padrão de lib/nfe/queries.ts (typeguard + fallback)
// ----------------------------------------------------------------------------

function normalizeLigante(row: unknown): LiganteCatalogoRow {
  const r = row as Record<string, unknown>;
  const categoria: LiganteCategoria = isLiganteCategoria(r.categoria as string)
    ? (r.categoria as LiganteCategoria)
    : "cap_convencional";
  return {
    id: r.id as string,
    codigo: r.codigo as string,
    nome: r.nome as string,
    categoria,
    nome_anp_oficial: (r.nome_anp_oficial as string | null) ?? null,
    descricao_padrao: (r.descricao_padrao as string | null) ?? null,
    norma_referencia: (r.norma_referencia as string | null) ?? null,
    url_referencia: (r.url_referencia as string | null) ?? null,
    ativo: Boolean(r.ativo),
    criado_em: r.criado_em as string,
  };
}

function normalizeMaterialPetreo(row: unknown): MaterialPetreoRow {
  const r = row as Record<string, unknown>;
  const categoria: MaterialPetreoCategoria = isMaterialPetreoCategoria(
    r.categoria as string
  )
    ? (r.categoria as MaterialPetreoCategoria)
    : "petreo";
  return {
    id: r.id as string,
    codigo: r.codigo as string,
    nome: r.nome as string,
    categoria,
    densidade_solta_t_m3:
      r.densidade_solta_t_m3 !== null && r.densidade_solta_t_m3 !== undefined
        ? Number(r.densidade_solta_t_m3)
        : null,
    densidade_compactada_t_m3:
      r.densidade_compactada_t_m3 !== null && r.densidade_compactada_t_m3 !== undefined
        ? Number(r.densidade_compactada_t_m3)
        : null,
    densidade_real_t_m3:
      r.densidade_real_t_m3 !== null && r.densidade_real_t_m3 !== undefined
        ? Number(r.densidade_real_t_m3)
        : null,
    descricao_padrao: (r.descricao_padrao as string | null) ?? null,
    norma_referencia: (r.norma_referencia as string | null) ?? null,
    url_referencia: (r.url_referencia as string | null) ?? null,
    ativo: Boolean(r.ativo),
    criado_em: r.criado_em as string,
  };
}
