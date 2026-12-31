"use server";

import { revalidatePath } from "next/cache";
import {
  requireUser,
  requireActiveObra,
  requireObraDaFicha,
  podeEscrever,
  podePreencherFicha,
  podeTransitarFicha,
  podeLigarEquipamentoLote,
  SO_CONSULTA,
} from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { z } from "@/lib/zod";
import { listEquipamentosLaboratorio, ligarEquipamentoFicha, soltarEquipamentoFicha } from "@/lib/ficha/laboratorio";
import { FICHA_STATUS_UPDATE_SCHEMA } from "@/lib/ficha/schema";
import { isFichaStatus, type FichaStatus } from "@/lib/ficha/status";
import { assinarFicha, updateFichaStatus } from "@/lib/ficha/queries";
import { fieldErrorsFirstOf } from "@/lib/form/field-errors";

/**
 * Server Actions — Fichas de Ensaios (T-40.0).
 *
 * Uma action: `updateFichaStatusAction` — state machine (FormData → zod →
 * updateFichaStatus). A criação de ficha mora no assistente
 * (`fichas/nova/actions.ts`); o antigo `createFichaAction` e o formulário
 * `FichaFormPanel` foram removidos.
 *
 * Revalidação: após sucesso, `revalidatePath("/fichas")` refaz a listagem
 * e `revalidatePath("/fichas/[id]")` refaz o detalhe.
 *
 * Retorno (discriminated union):
 *   { ok: true; fichaId } | { ok: false; error?; fieldErrors? } | null
 *
 * `null` = estado inicial (nunca submetido) — nenhum banner nesse caso.
 */

// ----------------------------------------------------------------------------
// updateFichaStatusAction — state machine
// ----------------------------------------------------------------------------

export type UpdateFichaStatusState =
  | { ok: true; fichaId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function updateFichaStatusAction(
  _prev: UpdateFichaStatusState,
  formData: FormData
): Promise<UpdateFichaStatusState> {
  // 1. Contexto server-side. A obra vem da ficha para o laboratório (sem obra ativa); os outros papéis seguem o cookie.
  const user = await requireUser();
  const fichaIdForm = String(formData.get("fichaId") ?? "").trim();
  const obraId = await requireObraDaFicha(fichaIdForm);
  const escreve = await podeEscrever(obraId);

  // 2. Extrai FormData.
  const raw = {
    fichaId: String(formData.get("fichaId") ?? "").trim(),
    novoStatus: String(formData.get("novoStatus") ?? "").trim(),
    justificativa: String(formData.get("justificativa") ?? "").trim(),
    parecer: String(formData.get("parecer") ?? "").trim(),
  };

  // 3. zod validação básica de forma.
  const parsed = FICHA_STATUS_UPDATE_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      fieldErrors: fieldErrorsFirstOf(parsed.error.issues),
      error: "Verifique os campos destacados.",
    };
  }

  // 4. Type-narrowing: zod garante `novoStatus: FichaStatus`.
  const novoStatus: FichaStatus = parsed.data.novoStatus;
  void isFichaStatus; // import mantém typeguard disponível p/ refinos futuros

  // 4b. Quem não escreve na obra: só o laboratório (0227). Anda entre rascunho, em coleta e em ensaio e descarta o
  // PRÓPRIO rascunho; validar, reprovar, repetir e reabrir ficam com o escritório (`podeTransitarFicha`).
  if (!escreve) {
    const supabase = await createServerClient();
    const { data: alvo } = await supabase
      .from("ficha_en_saio")
      .select("status, criado_por")
      .eq("id", parsed.data.fichaId)
      .maybeSingle();
    const ficha = alvo as { status: string; criado_por: string | null } | null;
    if (!ficha || !(await podeTransitarFicha(obraId, ficha, novoStatus, user.id))) {
      return {
        ok: false,
        error:
          novoStatus === "descartado"
            ? "O laboratório descarta só o próprio rascunho."
            : "O laboratório muda a ficha só entre rascunho, em coleta e em ensaio.",
      };
    }
  }

  // 5. Delega para queries.updateFichaStatus (state machine + role + RLS). O laboratório não grava parecer
  // (o banco recusa mudar o parecer ao descartar): o valor do formulário não segue por este caminho.
  const result = await updateFichaStatus(
    parsed.data.fichaId,
    obraId,
    novoStatus,
    {
      justificativa: parsed.data.justificativa,
      parecer: escreve ? parsed.data.parecer : undefined,
    }
  );

  if (result.error || !result.id) {
    return { ok: false, error: result.error ?? "Falha ao atualizar status." };
  }

  // 6. Revalidação — lista + detalhe.
  revalidatePath("/fichas");
  revalidatePath(`/fichas/${result.id}`);
  // O status muda a elegibilidade da ficha na média do lote.
  if (result.loteId) revalidatePath(`/lotes/${result.loteId}`);
  return { ok: true, fichaId: result.id };
}

// ----------------------------------------------------------------------------
// Equipamento da ficha (0227): o laboratório escolhe o equipamento usado
// ----------------------------------------------------------------------------

export type VinculoEquipamentoState = { ok: true } | { ok: false; error: string };

const GUID = z.string().guid();

const MSG_SO_FICHA_PROPRIA = "O laboratório liga equipamento e lote só na ficha que ele abriu.";

/** DECISÃO-373: equipamento e lote só na ficha do próprio laboratório (`podeLigarEquipamentoLote`); o banco confere de novo. */
async function negadoVinculo(
  userId: string,
  fichaId: string,
  obraId: string
): Promise<{ ok: false; error: string } | null> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("ficha_en_saio").select("criado_por").eq("id", fichaId).maybeSingle();
  const ficha = data as { criado_por: string | null } | null;
  if (!ficha) return { ok: false, error: "Ficha não encontrada." };
  if (await podeLigarEquipamentoLote(obraId, ficha, userId)) return null;
  return { ok: false, error: MSG_SO_FICHA_PROPRIA };
}

/** Quem preenche a ficha liga o equipamento ATIVO que a lista dele mostra; o banco confere de novo (política da 0227). */
export async function ligarEquipamentoFichaAction(fichaId: string, equipamentoId: string): Promise<VinculoEquipamentoState> {
  const user = await requireUser();
  if (!GUID.safeParse(fichaId).success || !GUID.safeParse(equipamentoId).success) return { ok: false, error: "Ficha ou equipamento inválido." };
  const obraId = await requireObraDaFicha(fichaId);
  if (!(await podePreencherFicha(obraId))) return { ok: false, error: SO_CONSULTA };
  const negado = await negadoVinculo(user.id, fichaId, obraId);
  if (negado) return negado;
  const escolhido = (await listEquipamentosLaboratorio()).find((e) => e.id === equipamentoId);
  if (!escolhido) return { ok: false, error: "Equipamento não encontrado." };
  if (!escolhido.ativo) return { ok: false, error: `Equipamento ${escolhido.codigo} está inativo.` };
  const r = await ligarEquipamentoFicha(fichaId, equipamentoId);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath(`/fichas/${fichaId}`);
  return { ok: true };
}

export async function soltarEquipamentoFichaAction(fichaId: string, equipamentoId: string): Promise<VinculoEquipamentoState> {
  const user = await requireUser();
  if (!GUID.safeParse(fichaId).success || !GUID.safeParse(equipamentoId).success) return { ok: false, error: "Ficha ou equipamento inválido." };
  const obraId = await requireObraDaFicha(fichaId);
  if (!(await podePreencherFicha(obraId))) return { ok: false, error: SO_CONSULTA };
  const negado = await negadoVinculo(user.id, fichaId, obraId);
  if (negado) return negado;
  const r = await soltarEquipamentoFicha(fichaId, equipamentoId);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath(`/fichas/${fichaId}`);
  return { ok: true };
}

/**
 * Assinatura do laudo (0259). Quem é laboratorista responsável o banco confere (`assinar_ficha`); aqui só passa quem preenche
 * ficha. `versao` é a que a pessoa está vendo.
 */
export async function assinarFichaAction(fichaId: string, versao: number): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireUser();
  if (!GUID.safeParse(fichaId).success || !Number.isInteger(versao)) return { ok: false, error: "Ficha inválida." };
  const obraId = await requireObraDaFicha(fichaId);
  if (!(await podePreencherFicha(obraId))) return { ok: false, error: SO_CONSULTA };
  const r = await assinarFicha(fichaId, obraId, versao);
  // Mesmo recusada, a ficha pode ter mudado (cálculo gravado): a tela lê de novo.
  revalidatePath("/fichas");
  revalidatePath(`/fichas/${fichaId}`);
  return r.error ? { ok: false, error: r.error } : { ok: true };
}

// ----------------------------------------------------------------------------
// devolverFichasEmLoteAction — T-234: devolve em lote as fichas em ensaio
// ----------------------------------------------------------------------------

export type DevolverFichasState =
  | { ok: true; devolvidas: number; falhas: { fichaId: string; error: string }[] }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

const MAX_DEVOLVER_LOTE = 100;
const MIN_MOTIVO = 20;

/**
 * "Devolver para correção" em lote = voltar a rascunho as fichas selecionadas
 * que ainda estão em ensaio, com um motivo único e obrigatório. Não reprova e não
 * abre NC (DECISÃO-368). Cada ficha passa pela mesma `updateFichaStatus` da ação
 * individual (papel de validador + RLS); falha numa não impede as demais.
 */
export async function devolverFichasEmLoteAction(
  _prev: DevolverFichasState,
  formData: FormData
): Promise<DevolverFichasState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const ids = [
    ...new Set(formData.getAll("fichaIds").map((v) => String(v).trim()).filter(Boolean)),
  ];
  const motivo = String(formData.get("justificativa") ?? "").trim();

  if (ids.length === 0) return { ok: false, error: "Selecione ao menos uma ficha." };
  if (ids.length > MAX_DEVOLVER_LOTE) {
    return { ok: false, error: `Máximo de ${MAX_DEVOLVER_LOTE} fichas por vez.` };
  }
  if (motivo.length < MIN_MOTIVO) {
    return { ok: false, error: `Informe o motivo (mínimo ${MIN_MOTIVO} caracteres).` };
  }

  let devolvidas = 0;
  const falhas: { fichaId: string; error: string }[] = [];
  for (const fichaId of ids) {
    const r = await updateFichaStatus(fichaId, obraId, "rascunho", {
      justificativa: motivo,
      apenasDe: "em_ensaio",
      devolucao: true,
    });
    if (r.error || !r.id) falhas.push({ fichaId, error: r.error ?? "Falha ao devolver." });
    else {
      devolvidas++;
      revalidatePath(`/fichas/${fichaId}`);
      if (r.loteId) revalidatePath(`/lotes/${r.loteId}`);
    }
  }

  revalidatePath("/fichas");
  return { ok: true, devolvidas, falhas };
}
