"use server";

import { autorizar, podeAdministrarCliente, podeEscrever, podeGerirLaboratorio, podeHabilitarLaboratorio } from "@/lib/auth";
import { z } from "@/lib/zod";
import { revalidatePath } from "next/cache";
import { LABORATORIO_FORM_SCHEMA } from "@/lib/laboratorio/schema";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { parseFormNumber } from "@/lib/form/parse-form-value";
import {
  createLaboratorio,
  updateLaboratorio,
  setObraLaboratorio,
  setResponsavel,
} from "@/lib/laboratorio/queries";

const SO_GESTOR = "Só o administrador ou o gestor cadastra e edita laboratório.";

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
  if (!(await podeGerirLaboratorio())) return { ok: false, error: SO_GESTOR };
  const parsed = LABORATORIO_FORM_SCHEMA.safeParse(parseRaw(formData));
  if (!parsed.success) {
    return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const result = await createLaboratorio(parsed.data);
  if (result.error) {
    if (result.id) revalidatePath("/laboratorios");
    return { ok: false, error: result.error };
  }

  revalidatePath("/laboratorios");
  return { ok: true, id: result.id! };
}

export async function updateLaboratorioAction(
  _prev: LaboratorioActionState,
  formData: FormData
): Promise<LaboratorioActionState> {
  if (!(await podeGerirLaboratorio())) return { ok: false, error: SO_GESTOR };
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

type ResponsavelState = { ok: true } | { ok: false; error: string };

const RESPONSAVEL_SCHEMA = z.object({
  laboratorio: z.guid("Laboratório inválido."),
  usuario: z.guid("Escolha a pessoa."),
  funcao: z.string().trim().min(2, "Escreva a função, com 2 letras ou mais.").max(80, "A função vai até 80 letras.").nullable(),
});

/** 0259 (DECISÃO-520): só o administrador do cliente marca ou desmarca quem assina o laudo. */
async function gravarResponsavel(laboratorio: string, usuario: string, funcao: string | null): Promise<ResponsavelState> {
  if (!(await podeEscrever()) || !podeAdministrarCliente(await autorizar())) {
    return { ok: false, error: "Só o administrador marca o laboratorista responsável." };
  }
  const dados = RESPONSAVEL_SCHEMA.safeParse({ laboratorio, usuario, funcao });
  if (!dados.success) return { ok: false, error: dados.error.issues[0]!.message };
  const r = await setResponsavel(dados.data.laboratorio, dados.data.usuario, dados.data.funcao);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath(`/laboratorios/${laboratorio}`);
  return { ok: true };
}

export async function marcarResponsavelAction(laboratorioId: string, usuarioId: string, funcao: string): Promise<ResponsavelState> {
  return gravarResponsavel(laboratorioId, usuarioId, funcao);
}

export async function desmarcarResponsavelAction(laboratorioId: string, usuarioId: string): Promise<ResponsavelState> {
  return gravarResponsavel(laboratorioId, usuarioId, null);
}

export async function toggleObraLaboratorioAction(
  laboratorioId: string,
  obraId: string,
  ativa: boolean
): Promise<{ ok: boolean; error?: string }> {
  if (!(await podeHabilitarLaboratorio(obraId))) return { ok: false, error: "Só o administrador ou o gestor da obra habilita laboratório." };
  const result = await setObraLaboratorio(obraId, laboratorioId, ativa);
  revalidatePath(`/laboratorios/${laboratorioId}`);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true };
}
