"use server";

import { podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { FORNECEDOR_FORM_SCHEMA } from "@/lib/fornecedor/schema";
import { createFornecedor, updateFornecedor } from "@/lib/fornecedor/queries";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { lerDadosBrasilapi } from "@/lib/form/dados-brasilapi";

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
