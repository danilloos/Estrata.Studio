"use server";

import { revalidatePath } from "next/cache";
import { requireUser, podeHabilitarEmpreiteira } from "@/lib/auth";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { lerEmpreiteira } from "./queries";
import { HABILITACAO_FORM_SCHEMA } from "./habilitacao_schema";
import { habilitarEmpreiteira, atualizarHabilitacao, encerrarHabilitacao, getHabilitacao } from "./habilitacao_queries";

/**
 * Actions da habilitação de empreiteira em obra (T-250.2e, DECISÃO-75). Botão e
 * action usam `podeHabilitarEmpreiteira(obra)` (SEC-5 item 4); a RLS `oe_manage`
 * repete a regra. Editar e encerrar conferem a obra GRAVADA na habilitação.
 */

const SEM_PERMISSAO = "Só o administrador do cliente ou o gestor da obra pode habilitar empreiteira.";

export type HabilitacaoActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

const texto = (fd: FormData, nome: string): string => String(fd.get(nome) ?? "").trim();

function raw(fd: FormData, obraId: string) {
  return {
    obra_id: obraId,
    data_inicio: texto(fd, "data_inicio"),
    data_fim: texto(fd, "data_fim"),
    contrato_numero: texto(fd, "contrato_numero"),
  };
}

export async function habilitarEmpreiteiraAction(
  _prev: HabilitacaoActionState,
  formData: FormData
): Promise<HabilitacaoActionState> {
  await requireUser();
  const obraId = texto(formData, "obra_id");
  const empreiteiraId = texto(formData, "empreiteira_id");
  if (!empreiteiraId) return { ok: false, error: "Empreiteira não identificada." };
  if (!obraId) return { ok: false, error: "Verifique os campos.", fieldErrors: { obra_id: "Selecione a obra" } };
  if (!(await podeHabilitarEmpreiteira(obraId))) return { ok: false, error: SEM_PERMISSAO };
  // A FK não vê RLS: a empreiteira tem de ser do cliente (a RLS esconde a de outro). O banco repete (oe_manage, 0134).
  const lida = await lerEmpreiteira(empreiteiraId);
  if (!lida.ok) return { ok: false, error: "Falha ao conferir a empreiteira. Tente de novo." };
  if (!lida.empreiteira) return { ok: false, error: "Empreiteira não encontrada neste cliente." };

  const parsed = HABILITACAO_FORM_SCHEMA.safeParse(raw(formData, obraId));
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const result = await habilitarEmpreiteira(empreiteiraId, parsed.data);
  if (result.error || !result.id) return { ok: false, error: result.error ?? "Falha ao salvar a habilitação." };

  revalidatePath(`/empreiteiras/${empreiteiraId}`);
  return { ok: true, id: result.id };
}

export async function atualizarHabilitacaoAction(
  _prev: HabilitacaoActionState,
  formData: FormData
): Promise<HabilitacaoActionState> {
  await requireUser();
  const id = texto(formData, "habilitacao_id");
  const atual = id ? await getHabilitacao(id) : null;
  if (!atual) return { ok: false, error: "Habilitação não encontrada." };
  if (!(await podeHabilitarEmpreiteira(atual.obra_id))) return { ok: false, error: SEM_PERMISSAO };

  const parsed = HABILITACAO_FORM_SCHEMA.safeParse(raw(formData, atual.obra_id));
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const result = await atualizarHabilitacao(id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/empreiteiras/${atual.empreiteira_id}`);
  return { ok: true, id };
}

export async function encerrarHabilitacaoAction(habilitacaoId: string): Promise<HabilitacaoActionState> {
  await requireUser();
  const atual = habilitacaoId ? await getHabilitacao(habilitacaoId) : null;
  if (!atual) return { ok: false, error: "Habilitação não encontrada." };
  if (!(await podeHabilitarEmpreiteira(atual.obra_id))) return { ok: false, error: SEM_PERMISSAO };

  const result = await encerrarHabilitacao(habilitacaoId);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/empreiteiras/${atual.empreiteira_id}`);
  return { ok: true, id: habilitacaoId };
}
