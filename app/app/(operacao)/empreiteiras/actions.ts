"use server";

import { autorizar, podeAdministrar, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { EMPREITEIRA_FORM_SCHEMA } from "@/lib/empreiteira/schema";
import { createEmpreiteira, updateEmpreiteira } from "@/lib/empreiteira/queries";

import { fieldErrorsOf } from "@/lib/form/field-errors";
import { lerDadosBrasilapi } from "@/lib/form/dados-brasilapi";
// A policy `empreiteira_write` exige o admin do cliente (`is_tenant_admin`).
const SO_ADMIN_CADASTRA = "Só o administrador do cliente cadastra empreiteira.";

export type EmpreiteiraActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

function parseRaw(formData: FormData) {
  return {
    nome: String(formData.get("nome") ?? "").trim(),
    cnpj: String(formData.get("cnpj") ?? "").trim(),
    razao_social: String(formData.get("razao_social") ?? "").trim(),
    nome_fantasia: String(formData.get("nome_fantasia") ?? "").trim(),
    situacao_cadastral: String(formData.get("situacao_cadastral") ?? "").trim(),
    cnae_descricao: String(formData.get("cnae_descricao") ?? "").trim(),
    municipio: String(formData.get("municipio") ?? "").trim(),
    uf: String(formData.get("uf") ?? "").trim(),
    cep: String(formData.get("cep") ?? "").trim(),
    contato_nome: String(formData.get("contato_nome") ?? "").trim(),
    contato_email: String(formData.get("contato_email") ?? "").trim(),
    contato_tel: String(formData.get("contato_tel") ?? "").trim(),
  };
}



export async function createEmpreiteiraAction(
  _prev: EmpreiteiraActionState,
  formData: FormData
): Promise<EmpreiteiraActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  if (!podeAdministrar(await autorizar())) return { ok: false, error: SO_ADMIN_CADASTRA };
  const parsed = EMPREITEIRA_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await createEmpreiteira(parsed.data, lerDadosBrasilapi(formData));
  if (result.error) return { ok: false, error: result.error };

  revalidatePath("/empreiteiras");
  return { ok: true, id: result.id! };
}

export async function updateEmpreiteiraAction(
  _prev: EmpreiteiraActionState,
  formData: FormData
): Promise<EmpreiteiraActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { ok: false, error: "ID da empreiteira ausente." };

  const parsed = EMPREITEIRA_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await updateEmpreiteira(id, parsed.data, lerDadosBrasilapi(formData));
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/empreiteiras");
  return { ok: true, id };
}
