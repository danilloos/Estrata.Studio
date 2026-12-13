"use server";

import { revalidatePath } from "next/cache";
import { requireActiveObra, podeGerirUsina } from "@/lib/auth";
import { CODIGO_USINA_SCHEMA, COORDENADA_USINA_SCHEMA } from "./schema";
import { codigoUsinaLivre, definirCodigoUsina, definirLocalizacaoUsina, getUsinaById } from "./queries";

/**
 * Código de usina livre no sistema todo (T-250 fatia 3b), a partir de uma base
 * (nome ou código digitado). Só para quem cadastra usina (mesma `podeGerirUsina`).
 * Devolve `null` se não há sugestão.
 */
export async function sugerirCodigoUsinaAction(base: string): Promise<string | null> {
  const obraId = await requireActiveObra();
  if (!(await podeGerirUsina(obraId))) return null;
  return codigoUsinaLivre(String(base ?? "").slice(0, 80));
}

export type DefinirCodigoUsinaState = { ok: true; id: string } | { ok: false; error: string };

const SO_GESTOR_USINA =
  "Só o administrador do cliente ou o gestor da obra pode cadastrar, alterar ou ligar usinas.";

/**
 * Define o código de uma usina que ainda não tem (T-250). Usada por /usinas e
 * /usinas/[id] (SEC-5 item 2: action de mais de uma rota mora em lib/<módulo>).
 * Troca de código já definido não existe.
 */
export async function definirCodigoUsinaAction(usinaId: string, codigo: string): Promise<DefinirCodigoUsinaState> {
  const obraId = await requireActiveObra();
  if (!(await podeGerirUsina(obraId))) return { ok: false, error: SO_GESTOR_USINA };
  if (!usinaId) return { ok: false, error: "Usina ausente." };

  // A usina tem de atender a obra ativa (mesma defesa de `updateUsina`).
  if (!(await getUsinaById(usinaId, obraId))) return { ok: false, error: "Usina não encontrada nesta obra." };

  const parsed = CODIGO_USINA_SCHEMA.safeParse(codigo);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Código inválido." };

  const result = await definirCodigoUsina(usinaId, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/usinas");
  revalidatePath(`/usinas/${usinaId}`);
  return { ok: true, id: usinaId };
}

/**
 * Define ou troca a coordenada da usina (T-250 4b-d): a conferência do GPS da saída (0139)
 * mede a distância até ela. Mesma permissão do botão (`podeGerirUsina`); grava só lat/lng.
 */
export async function definirLocalizacaoUsinaAction(
  usinaId: string,
  latitude: string,
  longitude: string
): Promise<DefinirCodigoUsinaState> {
  const obraId = await requireActiveObra();
  if (!(await podeGerirUsina(obraId))) return { ok: false, error: SO_GESTOR_USINA };
  if (!usinaId) return { ok: false, error: "Usina ausente." };
  if (!(await getUsinaById(usinaId, obraId))) return { ok: false, error: "Usina não encontrada nesta obra." };

  const parsed = COORDENADA_USINA_SCHEMA.safeParse({ latitude, longitude });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Coordenada inválida." };

  const result = await definirLocalizacaoUsina(usinaId, parsed.data.latitude, parsed.data.longitude);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/usinas");
  revalidatePath(`/usinas/${usinaId}`);
  return { ok: true, id: usinaId };
}
