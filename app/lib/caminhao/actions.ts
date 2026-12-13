"use server";

import { revalidatePath } from "next/cache";
import { requireUser, podeCadastrarCaminhao } from "@/lib/auth";
import { fotoComMimeReal } from "@/lib/anexo/tipo";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { CAMINHAO_FORM_SCHEMA, MOTORISTA_SCHEMA } from "./schema";
import { FOTO_MAX_BYTES, isAnguloFoto } from "./status";
import { criarCaminhao, enviarFotoCaminhao, trocarMotorista } from "./queries";

/**
 * Actions do caminhão (T-250 fatia 2). Ficam em `lib/caminhao` porque a
 * fatia 4 abre o mesmo cadastro a partir da saída (SEC-5 item 2). Botão e
 * action usam `podeCadastrarCaminhao` (SEC-5 item 4); a RLS repete a regra.
 *
 * As fotos sobem uma por chamada: 3 fotos de câmera juntas passariam do
 * limite de 10 MB do corpo da Server Action.
 */

const SEM_PERMISSAO =
  "Só o administrador do cliente, o gestor ou o fiscal da usina pode cadastrar caminhão.";

export type CaminhaoActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export type FotoCaminhaoState = { ok: true } | { ok: false; error?: string } | null;

const texto = (fd: FormData, nome: string): string => String(fd.get(nome) ?? "").trim();

export async function criarCaminhaoAction(_prev: CaminhaoActionState, formData: FormData): Promise<CaminhaoActionState> {
  await requireUser();
  if (!(await podeCadastrarCaminhao())) return { ok: false, error: SEM_PERMISSAO };

  const parsed = CAMINHAO_FORM_SCHEMA.safeParse({
    empreiteira_id: texto(formData, "empreiteira_id"),
    placa: texto(formData, "placa"),
    capacidade_t: texto(formData, "capacidade_t"),
    capacidade_m3: texto(formData, "capacidade_m3"),
    observacao: texto(formData, "observacao"),
    motorista_nome: texto(formData, "motorista_nome"),
    motorista_whatsapp: texto(formData, "motorista_whatsapp"),
  });
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await criarCaminhao(parsed.data);
  if (result.error || !result.id) return { ok: false, error: result.error ?? "Falha ao salvar o caminhão." };

  revalidatePath("/caminhoes");
  return { ok: true, id: result.id };
}

export type MotoristaState =
  | { ok: true }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

/** Troca o motorista do caminhão (DECISÃO-79); mesma permissão do cadastro. */
export async function trocarMotoristaAction(_prev: MotoristaState, formData: FormData): Promise<MotoristaState> {
  await requireUser();
  if (!(await podeCadastrarCaminhao())) return { ok: false, error: SEM_PERMISSAO };
  const caminhaoId = texto(formData, "caminhao_id");
  if (!caminhaoId) return { ok: false, error: "Caminhão não identificado." };
  const parsed = MOTORISTA_SCHEMA.safeParse({
    motorista_nome: texto(formData, "motorista_nome"),
    motorista_whatsapp: texto(formData, "motorista_whatsapp"),
  });
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const r = await trocarMotorista(caminhaoId, parsed.data.motorista_nome, parsed.data.motorista_whatsapp);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/caminhoes");
  revalidatePath("/saidas");
  return { ok: true };
}

export async function enviarFotoCaminhaoAction(_prev: FotoCaminhaoState, formData: FormData): Promise<FotoCaminhaoState> {
  await requireUser();
  if (!(await podeCadastrarCaminhao())) return { ok: false, error: SEM_PERMISSAO };

  const caminhaoId = texto(formData, "caminhao_id");
  const angulo = texto(formData, "angulo");
  const file = formData.get("foto");
  if (!caminhaoId) return { ok: false, error: "Caminhão não identificado." };
  if (!isAnguloFoto(angulo)) return { ok: false, error: "Ângulo da foto inválido." };
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Selecione a foto." };
  if (file.size > FOTO_MAX_BYTES) return { ok: false, error: "Foto acima de 8 MB." };

  // Tipo pelo CONTEÚDO, nunca pelo `file.type` do browser.
  const foto = await fotoComMimeReal(file);
  if (!foto.ok) return { ok: false, error: foto.error };

  const result = await enviarFotoCaminhao({ caminhaoId, angulo, file: foto.file, mime: foto.file.type });
  if (result.error) return { ok: false, error: result.error };

  revalidatePath("/caminhoes");
  return { ok: true };
}
