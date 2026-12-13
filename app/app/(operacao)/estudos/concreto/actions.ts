"use server";

import { podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { ESTUDO_CONCRETO_FORM_SCHEMA } from "@/lib/estudo_concreto/schema";
import { createEstudoConcreto, updateEstudoConcreto } from "@/lib/estudo_concreto/queries";

import { fieldErrorsOf } from "@/lib/form/field-errors";
export type EstudoConcretoActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

function parseRaw(formData: FormData) {
  return {
    numero: String(formData.get("numero") ?? "").trim(),
    tipo_concreto: String(formData.get("tipo_concreto") ?? "").trim(),
    fck_alvo_mpa: String(formData.get("fck_alvo_mpa") ?? "").trim(),
    fctm_alvo_mpa: String(formData.get("fctm_alvo_mpa") ?? "").trim(),
    consumo_cimento_alvo_kgm3: String(formData.get("consumo_cimento_alvo_kgm3") ?? "").trim(),
    abatimento_alvo_mm: String(formData.get("abatimento_alvo_mm") ?? "").trim(),
    relacao_agua_cimento_alvo: String(formData.get("relacao_agua_cimento_alvo") ?? "").trim(),
    observacao: String(formData.get("observacao") ?? "").trim(),
    ativo: formData.get("ativo") === "on" || formData.get("ativo") === "true",
  };
}


export async function createEstudoConcretoAction(
  _prev: EstudoConcretoActionState,
  formData: FormData
): Promise<EstudoConcretoActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = ESTUDO_CONCRETO_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const result = await createEstudoConcreto(parsed.data);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath("/estudos");
  return { ok: true, id: result.id! };
}

export async function updateEstudoConcretoAction(
  _prev: EstudoConcretoActionState,
  formData: FormData
): Promise<EstudoConcretoActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { ok: false, error: "ID do estudo ausente." };

  const parsed = ESTUDO_CONCRETO_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const result = await updateEstudoConcreto(id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/estudos");
  revalidatePath(`/estudos/concreto/${id}`);
  return { ok: true, id };
}
