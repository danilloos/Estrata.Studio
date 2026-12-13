"use server";

import { podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import {
  MALHA_FORM_SCHEMA,
  AMOSTRA_FORM_SCHEMA,
  DESCARTE_FORM_SCHEMA,
  buildAmostraPayload,
} from "@/lib/jazida_amostragem/schema";
import {
  createMalhaComPontos,
  createAmostra,
  descartarAmostra,
} from "@/lib/jazida_amostragem/queries";
import { erroDeCampo } from "@/lib/form/field-errors";

/**
 * Server actions da malha de investigação Etapa 2 + amostras (T-126).
 */
export interface MalhaActionState {
  ok: boolean;
  malhaId?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function criarMalhaAction(input: unknown): Promise<MalhaActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = MALHA_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<MalhaActionState>(parsed.error);

  const result = await createMalhaComPontos(parsed.data);
  if (result.error) return { ok: false, error: result.error, malhaId: result.malhaId };

  revalidatePath(`/jazidas/${parsed.data.jazida_id}`);
  return { ok: true, malhaId: result.malhaId };
}

export interface AmostraActionState {
  ok: boolean;
  id?: string;
  codigo?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function criarAmostraAction(
  jazidaId: string,
  input: unknown
): Promise<AmostraActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = AMOSTRA_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<AmostraActionState>(parsed.error);

  const payload = buildAmostraPayload(parsed.data);
  const result = await createAmostra(payload);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${jazidaId}`);
  return { ok: true, id: result.id, codigo: result.codigo };
}

export async function descartarAmostraAction(
  jazidaId: string,
  input: unknown
): Promise<AmostraActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = DESCARTE_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<AmostraActionState>(parsed.error);

  const result = await descartarAmostra(parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${jazidaId}`);
  return { ok: true };
}
