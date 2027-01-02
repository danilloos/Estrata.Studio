import { logger } from "@/lib/logger";
/**
 * Queries do Fornecedor (T-BrasilAPI).
 *
 * CRUD completo: list, create, update. RLS filtra por tenant automaticamente.
 * O `tenant_id` é resolvido server-side via `app_user.tenant_id` — nunca
 * confiado ao form.
 */

import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import type { FornecedorListRow, FornecedorFormValues } from "./schema";

/**
 * Resolve o tenant_id do usuário autenticado via app_user.
 */

/**
 * Lista fornecedores do tenant ativo, ordenados por nome.
 * Inclui os campos enriquecidos pela BrasilAPI (razao_social, situação, endereço).
 */
export async function listFornecedores(): Promise<FornecedorListRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("fornecedor")
    .select(
      "id, nome, cnpj, razao_social, situacao_cadastral, municipio, uf, ativo, homologado_ligante"
    )
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[fornecedor.listFornecedores]");
    return [];
  }

  return (data ?? []) as unknown as FornecedorListRow[];
}

/**
 * Cria um fornecedor no tenant ativo.
 * `tenant_id` é resolvido server-side (nunca do form).
 */
export async function createFornecedor(
  values: FornecedorFormValues,
  dadosBrasilapi: Record<string, unknown> | null = null
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("fornecedor")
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
      ativo: values.ativo,
      ...(values.homologado_ligante === undefined ? {} : { homologado_ligante: values.homologado_ligante }),
      dados_brasilapi: dadosBrasilapi,
      dados_brasilapi_em: dadosBrasilapi ? new Date().toISOString() : null,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[fornecedor.createFornecedor]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }

  return { id: data.id };
}

/**
 * Atualiza um fornecedor existente.
 */
export async function updateFornecedor(
  id: string,
  values: FornecedorFormValues,
  dadosBrasilapi: Record<string, unknown> | null = null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const { error } = await supabase
    .from("fornecedor")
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
      ativo: values.ativo,
      ...(values.homologado_ligante === undefined ? {} : { homologado_ligante: values.homologado_ligante }),
      ...(dadosBrasilapi
        ? {
            dados_brasilapi: dadosBrasilapi,
            dados_brasilapi_em: new Date().toISOString(),
          }
        : {}),
    })
    .eq("id", id);

  if (error) {
    logger.warn({ err: error }, "[fornecedor.updateFornecedor]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }

  return { ok: true };
}

/**
 * 0275: liga ou desliga a homologação do fornecedor para ligante e emulsão. O gatilho do banco recusa (42501)
 * quem não é administrador do cliente; a action já barra antes, e esta frase cobre a corrida.
 */
export async function definirHomologacaoLigante(
  id: string,
  homologado: boolean
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const { error } = await supabase.from("fornecedor").update({ homologado_ligante: homologado }).eq("id", id);

  if (error) {
    logger.warn({ err: error }, "[fornecedor.definirHomologacaoLigante]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO_HOMOLOGACAO) };
  }

  return { ok: true };
}

const MSG_ERRO_HOMOLOGACAO: MensagensErroBanco = {
  rls: "Só o administrador da empresa muda a homologação do fornecedor de ligante.",
  padrao: "Não foi possível mudar a homologação agora. Tente de novo.",
};

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado: você não tem permissão neste tenant.",
  duplicado: "Já existe um fornecedor com este nome neste tenant.",
  padrao: "Falha ao salvar fornecedor.",
};
