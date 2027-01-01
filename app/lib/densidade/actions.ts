"use server";

import { revalidatePath } from "next/cache";
import { podeConfirmarDensidade, requireActiveObra, requireUser } from "@/lib/auth";
import { fieldErrorsFrom } from "@/lib/form/field-errors";
import { parseFormNumber } from "@/lib/form/parse-form-value";
import { createDensidadeObra } from "./queries";
import { DENSIDADE_OBRA_SCHEMA } from "./schema";

export type DensidadeActionState = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> } | null;

/** Confirma a densidade medida em campo. O saldo de fresado recalcula sozinho: a massa não fica gravada. */
export async function confirmarDensidadeAction(formData: FormData): Promise<DensidadeActionState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeConfirmarDensidade(obraId))) {
    return { ok: false, error: "Só o administrador do cliente ou o gestor da obra confirma densidade." };
  }
  const texto = (campo: string) => String(formData.get(campo) ?? "");
  const parsed = DENSIDADE_OBRA_SCHEMA.safeParse({
    material_id: texto("material_id"),
    estado: texto("estado"),
    valor_t_m3: parseFormNumber(formData.get("valor_t_m3")),
    data: texto("data"),
    metodo: texto("metodo"),
    observacao: texto("observacao"),
  });
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos destacados.", fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  }
  const { error } = await createDensidadeObra(obraId, parsed.data);
  if (error) return { ok: false, error };
  for (const rota of ["/densidades", "/fresagem", "/rap", "/usinas"]) revalidatePath(rota, "layout");
  return { ok: true };
}
