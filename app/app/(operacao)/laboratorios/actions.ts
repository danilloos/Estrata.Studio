"use server";

import { podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { LABORATORIO_FORM_SCHEMA } from "@/lib/laboratorio/schema";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { parseFormNumber } from "@/lib/form/parse-form-value";
import {
  createLaboratorio,
  updateLaboratorio,
  setObraLaboratorio,
} from "@/lib/laboratorio/queries";

export type LaboratorioActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

function parseRaw(formData: FormData) {
  return {
    nome: String(formData.get("nome") ?? "").trim(),
    cnpj: String(formData.get("cnpj") ?? "").trim(),
    tipo_dono: String(formData.get("tipo_dono") ?? "concessionaria").trim(),
    empreiteira_id: String(formData.get("empreiteira_id") ?? "").trim(),
    endereco: String(formData.get("endereco") ?? "").trim(),
    municipio: String(formData.get("municipio") ?? "").trim(),
    uf: String(formData.get("uf") ?? "").trim(),
    latitude: parseFormNumber(formData.get("latitude")),
    longitude: parseFormNumber(formData.get("longitude")),
    contato_nome: String(formData.get("contato_nome") ?? "").trim(),
    contato_email: String(formData.get("contato_email") ?? "").trim(),
    contato_tel: String(formData.get("contato_tel") ?? "").trim(),
    ativo: formData.get("ativo") === "on" || formData.get("ativo") === "true",
    tipos_ensaio: formData.getAll("tipos_ensaio").map((v) => String(v)),
  };
}


export async function createLaboratorioAction(
  _prev: LaboratorioActionState,
  formData: FormData
): Promise<LaboratorioActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = LABORATORIO_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await createLaboratorio(parsed.data);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath("/laboratorios");
  return { ok: true, id: result.id! };
}

export async function updateLaboratorioAction(
  _prev: LaboratorioActionState,
  formData: FormData
): Promise<LaboratorioActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { ok: false, error: "ID do laboratório ausente." };

  const parsed = LABORATORIO_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await updateLaboratorio(id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/laboratorios");
  revalidatePath(`/laboratorios/${id}`);
  return { ok: true, id };
}

export async function toggleObraLaboratorioAction(
  laboratorioId: string,
  obraId: string,
  ativa: boolean
): Promise<{ ok: boolean; error?: string }> {
  if (!(await podeEscrever(obraId))) return { ok: false, error: SO_CONSULTA };
  const result = await setObraLaboratorio(obraId, laboratorioId, ativa);
  revalidatePath(`/laboratorios/${laboratorioId}`);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true };
}
