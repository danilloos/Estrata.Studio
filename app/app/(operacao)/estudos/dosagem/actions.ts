"use server";

/**
 * Server Actions — Projeto de Dosagem CBUQ (T-98 item 5).
 *
 * Espelha `fresagem/actions.ts`: FormData → parse compartilhado → zod →
 * queries.ts injeta tenant_id/project_id/criado_por. `fieldErrors` usa o path
 * completo (`.join(".")`) para marcar a linha do grid useFieldArray
 * ("componentes.0.ligante_id").
 */

import { revalidatePath } from "next/cache";
import {
  requireUser,
  getActiveObraContext,
  podeEscrever,
  podeAprovarDosagem,
  SO_CONSULTA,
  autorizar,
  podeAdministrar,
} from "@/lib/auth";
import { recalcularFichasDoTraco, type ResultadoRecalculoTraco } from "@/lib/ficha/recalculo_curva";
import { DOSAGEM_FORM_SCHEMA } from "@/lib/projeto_dosagem/schema";
import { parseDosagemRaw } from "@/lib/projeto_dosagem/parse";
import { createDosagem, updateDosagem, getDosagemById, updateDosagemStatus } from "@/lib/projeto_dosagem/queries";
import {
  isDosagemStatus,
  podeTransitarDosagem,
  exigeJustificativaDosagem,
  dosagemSoLeitura,
  MSG_DOSAGEM_SO_LEITURA,
  type DosagemStatus,
} from "@/lib/projeto_dosagem/status";
import { getGateEfetivo } from "@/lib/gate/queries";
import { logger } from "@/lib/logger";

import { fieldErrorsFrom } from "@/lib/form/field-errors";
export type DosagemActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;


export async function criarDosagemAction(
  _prev: DosagemActionState,
  formData: FormData
): Promise<DosagemActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const parsed = DOSAGEM_FORM_SCHEMA.safeParse(parseDosagemRaw(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos destacados.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const result = await createDosagem(parsed.data);
  if (!result.id) {
    return { ok: false, error: result.error ?? "Falha ao salvar dosagem." };
  }

  revalidatePath("/estudos");
  return { ok: true, id: result.id };
}

export async function atualizarDosagemAction(
  _prev: DosagemActionState,
  formData: FormData
): Promise<DosagemActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { ok: false, error: "Dosagem inválida." };

  await requireUser();

  const parsed = DOSAGEM_FORM_SCHEMA.safeParse(parseDosagemRaw(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: "Verifique os campos destacados.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const atual = await getDosagemById(id);
  if (!atual) return { ok: false, error: "Dosagem não encontrada." };
  if (dosagemSoLeitura(atual.status)) return { ok: false, error: MSG_DOSAGEM_SO_LEITURA };

  const result = await updateDosagem(id, parsed.data);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  revalidatePath("/estudos");
  revalidatePath(`/estudos/dosagem/${id}`);
  return { ok: true, id };
}

/**
 * Server Action — transição de status da dosagem (P4, mecanismo novo).
 * Espelha `updateLoteStatusAction`, sem fila offline (dosagem é conteúdo
 * de escritório, não captura de campo). "aprovado" exige o admin do
 * cliente (DECISÃO-112; `podeAprovarDosagem`, trava também no banco: migration 0161);
 * o gate `aprovar_dosagem` (`lib/gate/`) só decide a justificativa.
 */
export type DosagemStatusActionState =
  | { ok: true }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function updateDosagemStatusAction(
  _prev: DosagemStatusActionState,
  formData: FormData
): Promise<DosagemStatusActionState> {
  await requireUser();
  const { obraId } = await getActiveObraContext();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const id = String(formData.get("id") ?? "").trim();
  const novoStatusRaw = String(formData.get("novoStatus") ?? "").trim();
  const justificativaRaw = String(formData.get("justificativa") ?? "").trim();

  if (!id) return { ok: false, error: "Dosagem inválida." };
  if (!isDosagemStatus(novoStatusRaw)) {
    return { ok: false, error: "Status inválido." };
  }
  const novoStatus: DosagemStatus = novoStatusRaw;

  const dosagem = await getDosagemById(id);
  if (!dosagem || !isDosagemStatus(dosagem.status)) {
    return { ok: false, error: "Dosagem não encontrada." };
  }
  const statusAtual = dosagem.status;

  const gate =
    novoStatus === "aprovado" ? await getGateEfetivo(obraId, "aprovar_dosagem") : undefined;

  if (!podeTransitarDosagem(statusAtual, novoStatus)) {
    return {
      ok: false,
      error: `Transição ${statusAtual} → ${novoStatus} não é permitida.`,
    };
  }
  if (novoStatus === "aprovado" && !(await podeAprovarDosagem())) {
    return { ok: false, error: "Aprovar dosagem exige admin do cliente." };
  }

  const needsJustificativa = exigeJustificativaDosagem(novoStatus, gate);
  if (needsJustificativa && justificativaRaw.length < 10) {
    return {
      ok: false,
      error: "Justificativa obrigatória para esta transição (mínimo 10 caracteres).",
      fieldErrors: { justificativa: "Descreva o motivo (mínimo 10 caracteres)." },
    };
  }

  const result = await updateDosagemStatus(
    id,
    novoStatus,
    needsJustificativa ? justificativaRaw : null
  );
  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  revalidatePath("/estudos");
  revalidatePath(`/estudos/dosagem/${id}`);
  return { ok: true };
}

/**
 * Server Action — recalcula as fichas do traço pela curva de projeto (T-245 C3).
 * `simular` só conta (quem escreve); `aplicar` regrava as fichas abertas que mudam (admin do cliente).
 * Fichas validadas/reprovadas nunca são regravadas: só entram na contagem.
 */
export type RecalcularTracoState =
  | { ok: true; simulado: boolean; resultado: ResultadoRecalculoTraco }
  | { ok: false; error: string }
  | null;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function recalcularFichasDoTracoAction(
  _prev: RecalcularTracoState,
  formData: FormData
): Promise<RecalcularTracoState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const id = String(formData.get("id") ?? "").trim();
  const modo = String(formData.get("modo") ?? "").trim();
  if (!UUID_RE.test(id)) return { ok: false, error: "Dosagem inválida." };
  if (modo !== "simular" && modo !== "aplicar") return { ok: false, error: "Modo inválido." };

  if (modo === "aplicar" && !podeAdministrar(await autorizar())) {
    return { ok: false, error: "Aplicar o recálculo exige o administrador do cliente." };
  }

  try {
    const resultado = await recalcularFichasDoTraco({ dosagemId: id, simular: modo === "simular" });
    if (modo === "aplicar") revalidatePath("/fichas");
    return { ok: true, simulado: modo === "simular", resultado };
  } catch (err) {
    logger.warn({ err }, "[dosagem.recalcularFichasDoTracoAction]");
    return { ok: false, error: "Não foi possível recalcular as fichas do traço. Tente de novo." };
  }
}
