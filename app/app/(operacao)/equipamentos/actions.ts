"use server";

import { podeGerirEquipamento } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { EQUIPAMENTO_FORM_SCHEMA } from "@/lib/equipamento/schema";
import { createEquipamento, updateEquipamento } from "@/lib/equipamento/queries";

import { fieldErrorsOf } from "@/lib/form/field-errors";

const SO_GESTOR = "Só o administrador ou o gestor cadastra e edita equipamento.";
export type EquipamentoActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

function parseRaw(formData: FormData) {
  return {
    descricao: String(formData.get("descricao") ?? "").trim(),
    tipo: String(formData.get("tipo") ?? "").trim(),
    marca: String(formData.get("marca") ?? "").trim(),
    numero_certificado: String(formData.get("numero_certificado") ?? "").trim(),
    data_calibracao: String(formData.get("data_calibracao") ?? "").trim(),
    data_validade: String(formData.get("data_validade") ?? "").trim(),
    observacao: String(formData.get("observacao") ?? "").trim(),
    ativo: formData.get("ativo") === "on" || formData.get("ativo") === "true",
    tipos_ensaio: formData.getAll("tipos_ensaio").map((v) => String(v)),
  };
}


export async function createEquipamentoAction(
  _prev: EquipamentoActionState,
  formData: FormData
): Promise<EquipamentoActionState> {
  if (!(await podeGerirEquipamento())) return { ok: false, error: SO_GESTOR };
  const parsed = EQUIPAMENTO_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await createEquipamento(parsed.data);
  if (result.error) {
    if (result.id) revalidatePath("/equipamentos");
    return { ok: false, error: result.error };
  }

  revalidatePath("/equipamentos");
  return { ok: true, id: result.id! };
}

export async function updateEquipamentoAction(
  _prev: EquipamentoActionState,
  formData: FormData
): Promise<EquipamentoActionState> {
  if (!(await podeGerirEquipamento())) return { ok: false, error: SO_GESTOR };
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { ok: false, error: "ID do equipamento ausente." };

  const parsed = EQUIPAMENTO_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await updateEquipamento(id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/equipamentos");
  revalidatePath(`/equipamentos/${id}`);
  return { ok: true, id };
}
