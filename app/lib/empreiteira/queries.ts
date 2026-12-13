import { logger } from "@/lib/logger";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
/**
 * Queries da Empreiteira (T-BrasilAPI).
 * Tenant-scoped. Tem campos de contato extras.
 */

import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import type {
  EmpreiteiraListRow,
  EmpreiteiraFormValues,
  EmpreiteiraOption,
} from "./schema";


export async function listEmpreiteirasCRUD(): Promise<EmpreiteiraListRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("empreiteira")
    .select("id, nome, cnpj, razao_social, situacao_cadastral, municipio, uf, contato_nome, contato_tel")
    .is("excluido_em", null)
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[empreiteira.listEmpreiteirasCRUD]");
    return [];
  }

  return (data ?? []) as unknown as EmpreiteiraListRow[];
}

/**
 * Empreiteira do cliente por id (a RLS esconde a de outro cliente), distinguindo
 * "não existe" (`empreiteira: null`) de "falhou a leitura" (`ok: false`).
 */
export async function lerEmpreiteira(
  id: string
): Promise<{ ok: true; empreiteira: EmpreiteiraListRow | null } | { ok: false }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("empreiteira")
    .select("id, nome, cnpj, razao_social, situacao_cadastral, municipio, uf, contato_nome, contato_tel")
    .eq("id", id)
    .is("excluido_em", null)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[empreiteira.lerEmpreiteira]");
    return { ok: false };
  }
  return { ok: true, empreiteira: (data as unknown as EmpreiteiraListRow | null) ?? null };
}

/** Empreiteira do cliente por id; nula se não existe ou se a leitura falhou (páginas: 404). */
export async function getEmpreiteiraById(id: string): Promise<EmpreiteiraListRow | null> {
  const r = await lerEmpreiteira(id);
  return r.ok ? r.empreiteira : null;
}

export async function createEmpreiteira(
  values: EmpreiteiraFormValues,
  dadosBrasilapi: Record<string, unknown> | null = null
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("empreiteira")
    .insert({
      tenant_id: tenantId,
      nome: values.nome,
      cnpj: values.cnpj,
      razao_social: values.razao_social ?? null,
      nome_fantasia: values.nome_fantasia ?? null,
      situacao_cadastral: values.situacao_cadastral ?? null,
      cnae_descricao: values.cnae_descricao ?? null,
      municipio: values.municipio ?? null,
      uf: values.uf ?? null,
      cep: values.cep ?? null,
      contato_nome: values.contato_nome ?? null,
      contato_email: values.contato_email ?? null,
      contato_tel: values.contato_tel ?? null,
      criado_por: user.id,
      dados_brasilapi: dadosBrasilapi,
      dados_brasilapi_em: dadosBrasilapi ? new Date().toISOString() : null,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[empreiteira.createEmpreiteira]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }

  return { id: data.id };
}

export async function updateEmpreiteira(
  id: string,
  values: EmpreiteiraFormValues,
  dadosBrasilapi: Record<string, unknown> | null = null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const { error } = await supabase
    .from("empreiteira")
    .update({
      nome: values.nome,
      cnpj: values.cnpj,
      razao_social: values.razao_social ?? null,
      nome_fantasia: values.nome_fantasia ?? null,
      situacao_cadastral: values.situacao_cadastral ?? null,
      cnae_descricao: values.cnae_descricao ?? null,
      municipio: values.municipio ?? null,
      uf: values.uf ?? null,
      cep: values.cep ?? null,
      contato_nome: values.contato_nome ?? null,
      contato_email: values.contato_email ?? null,
      contato_tel: values.contato_tel ?? null,
      ...(dadosBrasilapi
        ? {
            dados_brasilapi: dadosBrasilapi,
            dados_brasilapi_em: new Date().toISOString(),
          }
        : {}),
    })
    .eq("id", id);

  if (error) {
    logger.warn({ err: error }, "[empreiteira.updateEmpreiteira]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }

  return { ok: true };
}

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado neste tenant.",
  duplicado: "Já existe uma empreiteira com este CNPJ neste tenant.",
  padrao: "Falha ao salvar empreiteira.",
};

// --------------------------------------------------------------------------
// Lista de opção (T-53 fatia 4 — veio de `lib/trecho/selects.ts`)
// --------------------------------------------------------------------------

/**
 * Lista empreiteiras vinculadas à obra ativa para o `<select>` no form T-29.
 *
 * Usa a relação `obra_empreiteira` (mig 0012) para escopo — só emergem
 * empreiteiras que têm contrato ativo nesta obra.
 */
export async function listEmpreiteirasForProducaoSelect(
  obraId: string
): Promise<EmpreiteiraOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra_empreiteira")
    .select(
      `
      empreiteira_id,
      empreiteira!inner ( id, nome )
      `
    )
    .eq("obra_id", obraId);

  if (error) {
    logger.warn({ err: error }, "[empreiteira.listEmpreiteirasForProducaoSelect]");
    return [];
  }

  return (data ?? [])
    .map((r) => {
      // PostgREST retorna nested embed como array mesmo p/ FK has-many;
      // `as unknown` contorna a inferência estrita do TS.
      const oe = r as unknown as {
        empreiteira: { id: string; nome: string } | null;
      };
      if (!oe.empreiteira) return null;
      return {
        id: oe.empreiteira.id,
        nome: oe.empreiteira.nome,
      };
    })
    .filter((x): x is EmpreiteiraOption => x !== null)
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
