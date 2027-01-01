"use server";

/**
 * Server actions do drill-down de usina (T-98 item 4). A usina vem do path
 * (não do form) e é revalidada contra a obra do cookie — defense-in-depth,
 * RLS só filtra pela obra, não garante usina ∈ obra.
 */

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeGerirUsina } from "@/lib/auth";
import { AJUSTE_RAP_FORM_SCHEMA, buildAjusteRapInsert } from "@/lib/estoque_rap/schema";
import { createAjusteRap } from "@/lib/estoque_rap/queries";
import { getUsinaById } from "@/lib/usina/queries";
import {
  DENSIDADE_TANQUE_SCHEMA,
  TANQUE_LIGANTE_FORM_SCHEMA,
  buildTanqueLiganteInsert,
} from "@/lib/tanque_ligante/schema";
import {
  createTanqueLigante,
  definirDensidadeTanque,
  desativarTanqueLigante,
} from "@/lib/tanque_ligante/queries";

import { erroDeCampo, fieldErrorsFrom } from "@/lib/form/field-errors";

const SO_GESTOR = "Só o administrador ou o gestor da obra muda os tanques e o saldo de RAP da usina.";
export interface AjusteActionState {
  ok: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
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
  if (!(await podeGerirUsina(obraId))) return { ok: false, error: SO_GESTOR };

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
  if (!(await podeGerirUsina(obraId))) return { ok: false, error: SO_GESTOR };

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

/** Densidade a 20 °C do tanque: vale para a medição quando a última carga chegou sem a dela. */
export async function definirDensidadeTanqueAction(
  usinaId: string,
  tanqueId: string,
  input: unknown
): Promise<{ ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> }> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeGerirUsina(obraId))) return { ok: false, error: SO_GESTOR };

  const parsed = DENSIDADE_TANQUE_SCHEMA.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsFrom(parsed.error.issues) };

  const usina = await getUsinaById(usinaId, obraId);
  if (!usina) {
    return { ok: false, error: "Usina não encontrada nesta obra — recarregue a página." };
  }

  const result = await definirDensidadeTanque(usinaId, tanqueId, parsed.data.densidade20);
  if (result.ok) revalidatePath(`/usinas/${usinaId}`);
  return result;
}

export async function desativarTanqueLiganteAction(
  usinaId: string,
  tanqueId: string
): Promise<AjusteActionState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeGerirUsina(obraId))) return { ok: false, error: SO_GESTOR };

  const usina = await getUsinaById(usinaId, obraId);
  if (!usina) {
    return { ok: false, error: "Usina não encontrada nesta obra — recarregue a página." };
  }

  const result = await desativarTanqueLigante(tanqueId);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/usinas/${usinaId}`);
  return { ok: true };
}
