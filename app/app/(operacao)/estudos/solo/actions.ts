"use server";

import { podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { ESTUDO_SOLO_FORM_SCHEMA } from "@/lib/estudo_solo/schema";
import { createEstudoSolo, updateEstudoSolo } from "@/lib/estudo_solo/queries";

import { fieldErrorsOf } from "@/lib/form/field-errors";
export type EstudoSoloActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

function parseRaw(formData: FormData) {
  return {
    numero: String(formData.get("numero") ?? "").trim(),
    tipo_fonte: String(formData.get("tipo_fonte") ?? "").trim(),
    nome_fonte: String(formData.get("nome_fonte") ?? "").trim(),
    jazida_id: String(formData.get("jazida_id") ?? "").trim(),
    material_tipo: String(formData.get("material_tipo") ?? "").trim(),
    isc_alvo: String(formData.get("isc_alvo") ?? "").trim(),
    teor_umidade_otima_alvo: String(formData.get("teor_umidade_otima_alvo") ?? "").trim(),
    densidade_maxima_seca_alvo: String(formData.get("densidade_maxima_seca_alvo") ?? "").trim(),
    expansao_max_alvo: String(formData.get("expansao_max_alvo") ?? "").trim(),
    observacao: String(formData.get("observacao") ?? "").trim(),
    ativo: formData.get("ativo") === "on" || formData.get("ativo") === "true",
  };
}


export async function createEstudoSoloAction(
  _prev: EstudoSoloActionState,
  formData: FormData
): Promise<EstudoSoloActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = ESTUDO_SOLO_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const result = await createEstudoSolo(parsed.data);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath("/estudos");
  return { ok: true, id: result.id! };
}

export async function updateEstudoSoloAction(
  _prev: EstudoSoloActionState,
  formData: FormData
): Promise<EstudoSoloActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { ok: false, error: "ID do estudo ausente." };

  const parsed = ESTUDO_SOLO_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const result = await updateEstudoSolo(id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/estudos");
  revalidatePath(`/estudos/solo/${id}`);
  return { ok: true, id };
}
