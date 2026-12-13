"use server";

import { revalidatePath } from "next/cache";
import { requireActiveObra, podeGerirUsina } from "@/lib/auth";
import { USINA_FORM_SCHEMA } from "@/lib/usina/schema";
import { createUsina, updateUsina, ligarUsinaObra } from "@/lib/usina/queries";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { lerDadosBrasilapi } from "@/lib/form/dados-brasilapi";

const SO_GESTOR_USINA =
  "Só o administrador do cliente ou o gestor da obra pode cadastrar, alterar ou ligar usinas.";

export type UsinaActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function createUsinaAction(
  _prev: UsinaActionState,
  formData: FormData
): Promise<UsinaActionState> {
  const obraId = await requireActiveObra();
  if (!(await podeGerirUsina(obraId))) return { ok: false, error: SO_GESTOR_USINA };

  const raw = {
    nome: String(formData.get("nome") ?? "").trim(),
    codigo: String(formData.get("codigo") ?? "").trim(),
    cnpj: String(formData.get("cnpj") ?? "").trim(),
    razao_social: String(formData.get("razao_social") ?? "").trim(),
    nome_fantasia: String(formData.get("nome_fantasia") ?? "").trim(),
    situacao_cadastral: String(formData.get("situacao_cadastral") ?? "").trim(),
    cnae_descricao: String(formData.get("cnae_descricao") ?? "").trim(),
    municipio: String(formData.get("municipio") ?? "").trim(),
    uf: String(formData.get("uf") ?? "").trim(),
    cep: String(formData.get("cep") ?? "").trim(),
    latitude: formData.get("latitude") ? Number(formData.get("latitude")) : undefined,
    longitude: formData.get("longitude") ? Number(formData.get("longitude")) : undefined,
    ativo: formData.get("ativo") !== "false",
    tecnico_responsavel_id: String(formData.get("tecnico_responsavel_id") ?? "").trim(),
  };

  const parsed = USINA_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsOf(parsed.error);
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }
  // T-250 (DECISÃO-71 P4): usina nova nasce com código.
  if (!parsed.data.codigo) {
    return {
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: { codigo: "Informe o código da usina (3 a 6 letras ou números)." },
    };
  }

  const result = await createUsina(obraId, parsed.data, lerDadosBrasilapi(formData));
  if (result.error) return { ok: false, error: result.error };

  revalidatePath("/usinas");
  return { ok: true, id: result.id! };
}

/** Liga uma usina do cliente à obra ativa (T-250). A RLS limita a admin do cliente ou gestor da obra. */
export async function ligarUsinaAction(usinaId: string): Promise<UsinaActionState> {
  const obraId = await requireActiveObra();
  if (!(await podeGerirUsina(obraId))) return { ok: false, error: SO_GESTOR_USINA };
  if (!usinaId) return { ok: false, error: "Usina ausente." };

  const result = await ligarUsinaObra(usinaId, obraId);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/usinas");
  return { ok: true, id: usinaId };
}

export async function updateUsinaAction(
  _prev: UsinaActionState,
  formData: FormData
): Promise<UsinaActionState> {
  const obraId = await requireActiveObra();
  if (!(await podeGerirUsina(obraId))) return { ok: false, error: SO_GESTOR_USINA };
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { ok: false, error: "ID da usina ausente." };

  const raw = {
    nome: String(formData.get("nome") ?? "").trim(),
    codigo: String(formData.get("codigo") ?? "").trim(),
    cnpj: String(formData.get("cnpj") ?? "").trim(),
    razao_social: String(formData.get("razao_social") ?? "").trim(),
    nome_fantasia: String(formData.get("nome_fantasia") ?? "").trim(),
    situacao_cadastral: String(formData.get("situacao_cadastral") ?? "").trim(),
    cnae_descricao: String(formData.get("cnae_descricao") ?? "").trim(),
    municipio: String(formData.get("municipio") ?? "").trim(),
    uf: String(formData.get("uf") ?? "").trim(),
    cep: String(formData.get("cep") ?? "").trim(),
    latitude: formData.get("latitude") ? Number(formData.get("latitude")) : undefined,
    longitude: formData.get("longitude") ? Number(formData.get("longitude")) : undefined,
    ativo: formData.get("ativo") !== "false",
    tecnico_responsavel_id: String(formData.get("tecnico_responsavel_id") ?? "").trim(),
  };

  const parsed = USINA_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsOf(parsed.error);
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  // Código definido não volta a nulo: regra do banco (trigger 0129), frase em MSG_ERRO.
  const result = await updateUsina(id, obraId, parsed.data, lerDadosBrasilapi(formData));
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/usinas");
  return { ok: true, id };
}
