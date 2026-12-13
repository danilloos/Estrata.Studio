"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";

import { requireUser, listAccessibleObras, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { createFicha } from "@/lib/ficha/queries";
import { FICHA_INSERT_SCHEMA, buildFichaInsert } from "@/lib/ficha/schema";
import { hojeLocal } from "@/lib/domain/format";

/**
 * Server Action do funil control-usina — recebimento de carga (2026-08-24).
 * Mesmo padrão de `app/(operacao)/fichas/nova/actions.ts` (funil geral):
 * zod antes de qualquer IO, valida pertencimento à obra, monta payload via
 * `FICHA_INSERT_SCHEMA`/`buildFichaInsert` (mesma regra do form completo).
 */

const ABRIR_FICHA_RECEBIMENTO_SCHEMA = z.object({
  obraId: z.string().guid("Obra inválida"),
  nfeId: z.string().guid("NF-e inválida"),
  feCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^FE\d{2}$/, "Tipo de ensaio (FE##) inválido"),
});

export type AbrirFichaRecebimentoResult =
  | { ok: true; fichaId: string; uniqueId: string | null }
  | { ok: false; error: string };

/** Abre a ficha de caracterização (FE14/15/17) vinculada à NF-e escolhida. */
export async function abrirFichaRecebimentoAction(input: {
  obraId: string;
  nfeId: string;
  feCode: string;
}): Promise<AbrirFichaRecebimentoResult> {
  const parsed = ABRIR_FICHA_RECEBIMENTO_SCHEMA.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const { obraId, nfeId, feCode } = parsed.data;
  if (!(await podeEscrever(obraId))) return { ok: false, error: SO_CONSULTA };

  await requireUser();

  const spec = FICHA_CATALOG[feCode];
  if (!spec) return { ok: false, error: `Ficha ${feCode} não catalogada.` };

  const obras = (await listAccessibleObras()) ?? [];
  const obra = obras.find((o) => o.id === obraId);
  if (!obra) return { ok: false, error: "Obra não disponível para o seu usuário." };

  const supabase = await createServerClient();
  const { data: nfe, error: nfeErr } = await supabase
    .from("nota_fiscal")
    .select("id, obra_id, numero")
    .eq("id", nfeId)
    .maybeSingle();
  if (nfeErr || !nfe) {
    if (nfeErr) logger.warn({ err: nfeErr }, "[usina-ensaios.abrirFicha.nfe]");
    return { ok: false, error: "NF-e não encontrada." };
  }
  if ((nfe.obra_id as string) !== obraId) {
    return { ok: false, error: "NF-e não pertence à obra selecionada." };
  }

  const hoje = hojeLocal();
  const formValues = {
    fe_code: feCode,
    familia: spec.familia,
    unidade: "A definir",
    obra: obra.nome,
    estaca_km: "A definir",
    contrato: "A definir",
    data_coleta: hoje,
    data_ensaio: hoje,
    atributos: {},
    resultado_bruto: {},
    nfe_id: nfeId,
  };
  const parsedValues = FICHA_INSERT_SCHEMA.safeParse(formValues);
  if (!parsedValues.success) {
    return { ok: false, error: parsedValues.error.issues[0]?.message ?? "Dados da ficha inválidos." };
  }
  const payload = buildFichaInsert(parsedValues.data, { tenantId: "", obraId, userId: null });
  const criada = await createFicha(obraId, payload);
  if (!criada.id) return { ok: false, error: criada.error ?? "Falha ao abrir a ficha." };

  revalidatePath("/fichas");
  revalidatePath("/usina-ensaios");
  revalidatePath("/nfe");
  revalidatePath(`/nfe/${nfeId}`);
  return { ok: true, fichaId: criada.id, uniqueId: criada.unique_id ?? null };
}
