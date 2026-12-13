"use server";

/**
 * Server actions do drill-down de usina (T-98 item 4). A usina vem do path
 * (não do form) e é revalidada contra a obra do cookie — defense-in-depth,
 * RLS só filtra pela obra, não garante usina ∈ obra.
 */

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import {
  AJUSTE_ESTOQUE_FORM_SCHEMA,
  buildAjusteEstoqueInsert,
} from "@/lib/estoque_ligante/schema";
import { createAjusteEstoque } from "@/lib/estoque_ligante/queries";
import { AJUSTE_RAP_FORM_SCHEMA, buildAjusteRapInsert } from "@/lib/estoque_rap/schema";
import { createAjusteRap } from "@/lib/estoque_rap/queries";
import { getUsinaById } from "@/lib/usina/queries";
import {
  TANQUE_LIGANTE_FORM_SCHEMA,
  buildTanqueLiganteInsert,
} from "@/lib/tanque_ligante/schema";
import {
  createTanqueLigante,
  desativarTanqueLigante,
} from "@/lib/tanque_ligante/queries";

import { erroDeCampo } from "@/lib/form/field-errors";
export interface AjusteActionState {
  ok: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}


/** Item do form de ligante dentro da usina — a usina já é o contexto da página. */
const AJUSTE_LIGANTE_ITEM_SCHEMA = AJUSTE_ESTOQUE_FORM_SCHEMA.omit({
  usina_id: true,
});

export async function criarAjusteLiganteAction(
  usinaId: string,
  input: unknown
): Promise<AjusteActionState> {
  // T-117: autenticar ANTES de validar. Sem impacto de segurança real (a
  // escrita adiante passa por RLS), mas valida-primeiro gasta trabalho em
  // request não autenticado e inverte a ordem que o resto do projeto usa.
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const parsed = AJUSTE_LIGANTE_ITEM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<AjusteActionState>(parsed.error);

  const usina = await getUsinaById(usinaId, obraId);
  if (!usina) {
    return { ok: false, error: "Usina não encontrada nesta obra — recarregue a página." };
  }

  const payload = buildAjusteEstoqueInsert(
    { ...parsed.data, usina_id: usinaId },
    obraId
  );
  const result = await createAjusteEstoque(payload);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/usinas/${usinaId}`);
  revalidatePath("/usinas");
  return { ok: true, id: result.id };
}

export async function criarAjusteRapAction(
  usinaId: string,
  input: unknown
): Promise<AjusteActionState> {
  // T-117: autenticar ANTES de validar. Sem impacto de segurança real (a
  // escrita adiante passa por RLS), mas valida-primeiro gasta trabalho em
  // request não autenticado e inverte a ordem que o resto do projeto usa.
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const parsed = AJUSTE_RAP_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<AjusteActionState>(parsed.error);

  const usina = await getUsinaById(usinaId, obraId);
  if (!usina) {
    return { ok: false, error: "Usina não encontrada nesta obra — recarregue a página." };
  }

  const payload = buildAjusteRapInsert(parsed.data, obraId, usinaId);
  const result = await createAjusteRap(payload);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/usinas/${usinaId}`);
  revalidatePath("/usinas");
  return { ok: true, id: result.id };
}

export async function criarTanqueLiganteAction(
  usinaId: string,
  input: unknown
): Promise<AjusteActionState> {
  // T-117: autenticar ANTES de validar. Sem impacto de segurança real (a
  // escrita adiante passa por RLS), mas valida-primeiro gasta trabalho em
  // request não autenticado e inverte a ordem que o resto do projeto usa.
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const parsed = TANQUE_LIGANTE_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<AjusteActionState>(parsed.error);

  const usina = await getUsinaById(usinaId, obraId);
  if (!usina) {
    return { ok: false, error: "Usina não encontrada nesta obra — recarregue a página." };
  }

  const payload = buildTanqueLiganteInsert(parsed.data, obraId, usinaId);
  const result = await createTanqueLigante(payload);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/usinas/${usinaId}`);
  return { ok: true, id: result.id };
}

export async function desativarTanqueLiganteAction(
  usinaId: string,
  tanqueId: string
): Promise<AjusteActionState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const usina = await getUsinaById(usinaId, obraId);
  if (!usina) {
    return { ok: false, error: "Usina não encontrada nesta obra — recarregue a página." };
  }

  const result = await desativarTanqueLigante(tanqueId);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/usinas/${usinaId}`);
  return { ok: true };
}
