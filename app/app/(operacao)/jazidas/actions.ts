"use server";

import { revalidatePath } from "next/cache";
import { requireUser, podeEscrever, podeGerirJazida, SO_CONSULTA } from "@/lib/auth";
import {
  JAZIDA_FORM_SCHEMA,
  PONTO_COLETA_FORM_SCHEMA,
  buildJazidaPayload,
  buildPontoColetaInsert,
  FOTO_MAX_BYTES,
} from "@/lib/jazida/schema";
import {
  createJazida,
  updateJazida,
  createPontoColeta,
  createPontoColetaCamada,
  excluirPontoColetaCamada,
  attachPontoFoto,
} from "@/lib/jazida/queries";
import type { GeoCaptura } from "@/lib/hooks/useGeoCaptura";

import { erroDeCampo } from "@/lib/form/field-errors";
import { fotoComMimeReal } from "@/lib/anexo/tipo";
import { envioIdOuNada } from "@/lib/envio";

const SO_ADMIN = "Só o administrador do cliente cadastra e edita jazida.";
export interface JazidaActionState {
  ok: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}


export async function criarJazidaAction(
  input: unknown,
  geo: GeoCaptura | null
): Promise<JazidaActionState> {
  if (!(await podeGerirJazida())) return { ok: false, error: SO_ADMIN };
  const parsed = JAZIDA_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<JazidaActionState>(parsed.error);

  await requireUser();
  const payload = buildJazidaPayload(parsed.data);
  const result = await createJazida(payload, geo);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath("/jazidas");
  return { ok: true, id: result.id };
}

export async function salvarJazidaAction(
  id: string,
  input: unknown,
  geo: GeoCaptura | null
): Promise<JazidaActionState> {
  if (!(await podeGerirJazida())) return { ok: false, error: SO_ADMIN };
  const parsed = JAZIDA_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<JazidaActionState>(parsed.error);

  await requireUser();
  const payload = buildJazidaPayload(parsed.data);
  const result = await updateJazida(id, payload, geo);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/jazidas");
  revalidatePath(`/jazidas/${id}`);
  return { ok: true, id };
}

export async function criarPontoColetaAction(
  input: unknown,
  geo: GeoCaptura | null
): Promise<JazidaActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = PONTO_COLETA_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<JazidaActionState>(parsed.error);

  await requireUser();
  const payload = buildPontoColetaInsert(parsed.data);
  const result = await createPontoColeta(payload, geo);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${parsed.data.jazida_id}`);
  return { ok: true, id: result.id };
}

// ---------------------------------------------------------------------------
// Camadas — input numérico vem como string do form (mesmo padrão numericOptional)
// ---------------------------------------------------------------------------

export interface CamadaInput {
  ordem: string;
  cota_inicial_m: string;
  cota_final_m: string;
  espessura_m: string;
  horizonte_aproveitavel: boolean;
  descricao: string;
}

function parseOptNumber(v: string): number | null {
  if (!v.trim()) return null;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export async function criarCamadaAction(
  pontoColetaId: string,
  jazidaId: string,
  input: CamadaInput
): Promise<JazidaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const ordem = Number(input.ordem);
  if (!Number.isInteger(ordem) || ordem < 1) {
    return { ok: false, error: "Ordem deve ser um inteiro ≥ 1.", fieldErrors: { ordem: "Ordem ≥ 1" } };
  }
  const result = await createPontoColetaCamada(pontoColetaId, {
    ordem,
    cota_inicial_m: parseOptNumber(input.cota_inicial_m),
    cota_final_m: parseOptNumber(input.cota_final_m),
    espessura_m: parseOptNumber(input.espessura_m),
    horizonte_aproveitavel: input.horizonte_aproveitavel,
    descricao: input.descricao.trim() || null,
  });
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${jazidaId}`);
  return { ok: true, id: result.id };
}

export async function excluirCamadaAction(
  camadaId: string,
  jazidaId: string
): Promise<JazidaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const result = await excluirPontoColetaCamada(camadaId);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath(`/jazidas/${jazidaId}`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Foto — FormData com File (mesmo padrão anexarFotoAction do T-66)
// ---------------------------------------------------------------------------

export interface AnexarPontoFotoState {
  ok: boolean;
  error?: string;
}

export async function anexarPontoFotoAction(
  _prev: AnexarPontoFotoState | null,
  formData: FormData
): Promise<AnexarPontoFotoState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const pontoColetaId = String(formData.get("ponto_coleta_id") ?? "");
  const jazidaId = String(formData.get("jazida_id") ?? "");
  const file = formData.get("foto");

  if (!pontoColetaId || !jazidaId) return { ok: false, error: "Ponto não identificado." };
  if (!(file instanceof File)) return { ok: false, error: "Selecione uma foto." };
  if (file.size > FOTO_MAX_BYTES) return { ok: false, error: "Foto acima de 8 MB." };
  const foto = await fotoComMimeReal(file);
  if (!foto.ok) return { ok: false, error: foto.error };

  // Identificador do envio gerado no aparelho; o segundo envio igual devolve a mesma foto (sem erro).
  const result = await attachPontoFoto({
    pontoColetaId,
    jazidaId,
    file: foto.file,
    envioId: envioIdOuNada(formData.get("envio_id")),
  });
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${jazidaId}`);
  return { ok: true };
}
