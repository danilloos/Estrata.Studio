"use server";

import { revalidatePath } from "next/cache";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAdminContext } from "@/lib/admin/queries";
import type { AdminActionState } from "@/lib/admin/_shared";
import { LIGANTE_FORM_SCHEMA, MATERIAL_PETREO_FORM_SCHEMA } from "./schema";

/**
 * Actions dos catálogos canônicos (T-91) — CRUD restrito a platform_admin.
 * Mesmo padrão de `lib/admin/actions.ts::criarTenantAction`: guard
 * `isPlatformAdmin` + `createAdminClient()` (service_role, bypassa RLS —
 * a tabela não tem policy de escrita pra `authenticated`, então sem o
 * service_role NINGUÉM grava, nem um platform_admin "convencido" via RLS).
 */

const NEGADO: AdminActionState = {
  ok: false,
  error: "Acesso negado: só administradores da plataforma podem editar este catálogo.",
};

async function autorizar() {
  const ctx = await getAdminContext();
  return ctx?.isPlatformAdmin ? ctx : null;
}

// ----------------------------------------------------------------------------
// Ligantes / emulsões
// ----------------------------------------------------------------------------

export async function salvarLiganteAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!ctx) return NEGADO;

  const parsed = LIGANTE_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos.", fieldErrors: flatten(parsed.error) };
  }
  const v = parsed.data;
  const admin = createAdminClient();

  const payload = {
    codigo: v.codigo,
    nome: v.nome,
    categoria: v.categoria,
    nome_anp_oficial: v.nome_anp_oficial ?? null,
    descricao_padrao: v.descricao_padrao ?? null,
    norma_referencia: v.norma_referencia ?? null,
    url_referencia: v.url_referencia ?? null,
    ativo: v.ativo,
  };

  const { error } = v.id
    ? await admin.from("ligante").update(payload).eq("id", v.id)
    : await admin.from("ligante").insert(payload);

  if (error) {
    logger.error({ err: error }, "[insumo.salvarLiganteAction]");
    if ((error as { code?: string }).code === "23505") {
      return { ok: false, error: "Já existe um ligante com este código.", fieldErrors: { codigo: "Código já em uso." } };
    }
    return { ok: false, error: "Falha ao salvar o ligante. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/insumos");
  return { ok: true };
}

export async function excluirLiganteAction(id: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!ctx) return NEGADO;

  const admin = createAdminClient();
  const { error } = await admin.from("ligante").delete().eq("id", id);

  if (error) {
    logger.error({ err: error }, "[insumo.excluirLiganteAction]");
    if ((error as { code?: string }).code === "23503") {
      return { ok: false, error: "Ligante em uso por NF-e cadastrada — desative em vez de excluir." };
    }
    return { ok: false, error: "Falha ao excluir o ligante." };
  }

  revalidatePath("/admin/insumos");
  return { ok: true };
}

// ----------------------------------------------------------------------------
// Materiais pétreos
// ----------------------------------------------------------------------------

export async function salvarMaterialPetreoAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!ctx) return NEGADO;

  const parsed = MATERIAL_PETREO_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Dados inválidos.", fieldErrors: flatten(parsed.error) };
  }
  const v = parsed.data;
  const admin = createAdminClient();

  const payload = {
    codigo: v.codigo,
    nome: v.nome,
    categoria: v.categoria,
    densidade_solta_t_m3: v.densidade_solta_t_m3 ?? null,
    densidade_compactada_t_m3: v.densidade_compactada_t_m3 ?? null,
    densidade_real_t_m3: v.densidade_real_t_m3 ?? null,
    descricao_padrao: v.descricao_padrao ?? null,
    norma_referencia: v.norma_referencia ?? null,
    url_referencia: v.url_referencia ?? null,
    ativo: v.ativo,
  };

  const { error } = v.id
    ? await admin.from("material_petreo_padrao").update(payload).eq("id", v.id)
    : await admin.from("material_petreo_padrao").insert(payload);

  if (error) {
    logger.error({ err: error }, "[insumo.salvarMaterialPetreoAction]");
    if ((error as { code?: string }).code === "23505") {
      return { ok: false, error: "Já existe um material com este código.", fieldErrors: { codigo: "Código já em uso." } };
    }
    return { ok: false, error: "Falha ao salvar o material. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/insumos");
  return { ok: true };
}

export async function excluirMaterialPetreoAction(id: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!ctx) return NEGADO;

  const admin = createAdminClient();
  const { error } = await admin.from("material_petreo_padrao").delete().eq("id", id);

  if (error) {
    logger.error({ err: error }, "[insumo.excluirMaterialPetreoAction]");
    return { ok: false, error: "Falha ao excluir o material." };
  }

  revalidatePath("/admin/insumos");
  return { ok: true };
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function flatten(error: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(error.flatten().fieldErrors)) {
    if (v && v[0]) out[k] = v[0];
  }
  return out;
}
