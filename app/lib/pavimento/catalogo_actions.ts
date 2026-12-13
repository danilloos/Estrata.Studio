"use server";

import { revalidatePath } from "next/cache";
import { PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA } from "./schema";
import { createCamadaTipo, updateCamadaTipo } from "./queries";
import { requireUser } from "@/lib/auth";

import { erroDeCampo } from "@/lib/form/field-errors";
/**
 * T-68 — escrita do catálogo de tipo de camada (admin).
 *
 * A RLS (`pav_camada_tipo_write`, migration 0035) já é a fronteira de
 * autorização completa — `queries.ts` (`createCamadaTipo`/`updateCamadaTipo`)
 * já traduz o erro de RLS (42501) para mensagem amigável via
 * `translatePgError`; esta camada só repassa.
 */

export interface CamadaTipoActionState {
  ok: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}


export async function criarCamadaTipoAction(input: unknown): Promise<CamadaTipoActionState> {
  await requireUser();
  const parsed = PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<CamadaTipoActionState>(parsed.error);

  const result = await createCamadaTipo(parsed.data);
  if (result.error) {
    return { ok: false, error: result.error };
  }

  revalidatePath("/admin/pavimento-camadas");
  return { ok: true, id: result.id };
}

export async function atualizarCamadaTipoAction(
  id: string,
  input: unknown
): Promise<CamadaTipoActionState> {
  await requireUser();
  const parsed = PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<CamadaTipoActionState>(parsed.error);

  const result = await updateCamadaTipo(id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/admin/pavimento-camadas");
  return { ok: true, id };
}
