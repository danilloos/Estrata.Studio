"use server";

import { autorizar, podeAdministrarCliente, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { FORNECEDOR_FORM_SCHEMA } from "@/lib/fornecedor/schema";
import { createFornecedor, definirHomologacaoLigante, updateFornecedor } from "@/lib/fornecedor/queries";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { lerDadosBrasilapi } from "@/lib/form/dados-brasilapi";

/** 0275: só o administrador do cliente manda a marca; para os demais a chave nem existe (o banco força false ao criar). */
async function marcaDeHomologacao(formData: FormData): Promise<{ homologado_ligante?: boolean }> {
  return podeAdministrarCliente(await autorizar()) ? { homologado_ligante: formData.get("homologado_ligante") === "on" } : {};
}

/** 0275: homologar ou retirar a homologação de ligante e emulsão. Só o administrador do cliente; o banco confere de novo. */
export async function alterarHomologacaoLiganteAction(
  id: string,
  homologado: boolean
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!podeAdministrarCliente(await autorizar())) {
    return { ok: false, error: "Só o administrador da empresa homologa fornecedor de ligante." };
  }
  const r = await definirHomologacaoLigante(id, homologado);
  if (r.ok) revalidatePath("/fornecedores");
  return r;
}

/**
 * Server Action — criar fornecedor (T-BrasilAPI).
 *
 * O `tenant_id` é resolvido server-side na query (nunca do form).
 * O `dados_brasilapi` (snapshot da Receita) pode ser passado via hidden input
 * serializado em JSON quando o lookup CNPJ foi feito no form.
 */
export type FornecedorActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function createFornecedorAction(
  _prev: FornecedorActionState,
  formData: FormData
): Promise<FornecedorActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const raw = {
    nome: String(formData.get("nome") ?? "").trim(),
    cnpj: String(formData.get("cnpj") ?? "").trim(),
    razao_social: String(formData.get("razao_social") ?? "").trim(),
    nome_fantasia: String(formData.get("nome_fantasia") ?? "").trim(),
    situacao_cadastral: String(formData.get("situacao_cadastral") ?? "").trim(),
    cnae_descricao: String(formData.get("cnae_descricao") ?? "").trim(),
    municipio: String(formData.get("municipio") ?? "").trim(),
    uf: String(formData.get("uf") ?? "").trim(),
    cep: String(formData.get("cep") ?? "").trim(),
    ativo: formData.get("ativo") !== "false",
    ...(await marcaDeHomologacao(formData)),
  };

  const parsed = FORNECEDOR_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsOf(parsed.error);
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  // dados_brasilapi (hidden input JSON, opcional), reduzido aos campos permitidos (T-260, D16)
  const result = await createFornecedor(parsed.data, lerDadosBrasilapi(formData));
  if (result.error) {
    return { ok: false, error: result.error };
  }

  revalidatePath("/fornecedores");
  return { ok: true, id: result.id! };
}

/**
 * Server Action — atualizar fornecedor (T-BrasilAPI).
 */
export async function updateFornecedorAction(
  _prev: FornecedorActionState,
  formData: FormData
): Promise<FornecedorActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const id = String(formData.get("id") ?? "").trim();
  if (!id) {
    return { ok: false, error: "ID do fornecedor ausente." };
  }

  const raw = {
    nome: String(formData.get("nome") ?? "").trim(),
    cnpj: String(formData.get("cnpj") ?? "").trim(),
    razao_social: String(formData.get("razao_social") ?? "").trim(),
    nome_fantasia: String(formData.get("nome_fantasia") ?? "").trim(),
    situacao_cadastral: String(formData.get("situacao_cadastral") ?? "").trim(),
    cnae_descricao: String(formData.get("cnae_descricao") ?? "").trim(),
    municipio: String(formData.get("municipio") ?? "").trim(),
    uf: String(formData.get("uf") ?? "").trim(),
    cep: String(formData.get("cep") ?? "").trim(),
    ativo: formData.get("ativo") !== "false",
    ...(await marcaDeHomologacao(formData)),
  };

  const parsed = FORNECEDOR_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsOf(parsed.error);
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  const result = await updateFornecedor(id, parsed.data, lerDadosBrasilapi(formData));
  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  revalidatePath("/fornecedores");
  return { ok: true, id };
}
