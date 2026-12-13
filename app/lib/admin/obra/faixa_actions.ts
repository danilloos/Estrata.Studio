"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";
import { erroDeCampo } from "@/lib/form/field-errors";
import { faixaObraFormSchema } from "../schema";
import { derivarGeometriaFaixa } from "@/lib/malha/geometria";
import { NEGADO, type AdminActionState } from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { rodoviaExisteNaMalha } from "@/lib/malha/queries";

/**
 * Faixas de uma obra (T-169 f6, etapa Obras do wizard). Espelho de
 * `../lote/faixa_actions.ts` — mesma mecânica de autorização, DUAS diferenças
 * de regra: sobreposição NÃO é barrada (uma obra pode invadir a faixa do
 * lote/outra obra — vira o aviso "fora do lote" derivado na leitura, §6.3) e
 * intervalo pontual (km_final = km_inicial) é válido para obras do tipo ponto.
 */
export async function adicionarFaixaObraAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return NEGADO;

  const parsed = faixaObraFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);
  const faixa = parsed.data;

  const supabase = await createServerClient();
  const { data: obra } = await supabase
    .from("obra")
    .select("id, projeto_id")
    .eq("id", faixa.obra_id)
    .maybeSingle();
  if (!obra) return NEGADO;

  if (!(await rodoviaExisteNaMalha(supabase, obra.projeto_id as string, faixa.rodovia))) {
    return {
      ok: false,
      error: "Rodovia fora da malha.",
      fieldErrors: { rodovia: `${faixa.rodovia} não existe na malha desta concessão.` },
    };
  }

  // Geometria da faixa e ponto da obra: triggers da 0086 (§5). Aqui só
  // barramos intervalo sem malha.
  const geometria = await derivarGeometriaFaixa(
    supabase,
    obra.projeto_id as string,
    faixa.rodovia,
    faixa.km_inicial,
    faixa.km_final
  );
  if (!geometria.ponto) {
    return {
      ok: false,
      error: "Não há malha cadastrada neste intervalo.",
      fieldErrors: { km_inicial: "Nenhum marco da malha entre o km inicial e o final informados." },
    };
  }

  // `ordem` = próxima da obra (o PostgREST não devolve sequência garantida
  // sem select; ler o máximo é suficiente — faixas são poucas).
  const { data: existentes } = await supabase
    .from("obra_faixa")
    .select("ordem")
    .eq("obra_id", obra.id);
  const ordem = ((existentes ?? []).reduce((max, f) => Math.max(max, f.ordem), 0) ?? 0) + 1;

  const { error } = await createAdminClient().from("obra_faixa").insert({
    tenant_id: ctx!.tenantId,
    projeto_id: obra.projeto_id,
    obra_id: obra.id,
    ordem,
    rodovia: faixa.rodovia,
    km_inicial: faixa.km_inicial,
    km_final: faixa.km_final,
    sentido: faixa.sentido,
    criado_por: ctx!.userId,
  });

  if (error) {
    logger.error({ err: error }, "[admin.adicionarFaixaObraAction]");
    return { ok: false, error: "Falha ao gravar a faixa. Tente novamente." };
  }

  revalidatePath("/admin/implantacao");
  return { ok: true };
}

export async function removerFaixaObraAction(faixaId: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!z.string().guid().safeParse(faixaId).success) return NEGADO;

  const supabase = await createServerClient();
  const { data: faixa } = await supabase.from("obra_faixa").select("id").eq("id", faixaId).maybeSingle();
  if (!faixa) return NEGADO;

  const { error } = await createAdminClient().from("obra_faixa").delete().eq("id", faixaId);
  if (error) {
    logger.error({ err: error }, "[admin.removerFaixaObraAction]");
    return { ok: false, error: "Falha ao remover a faixa. Tente novamente." };
  }

  revalidatePath("/admin/implantacao");
  return { ok: true };
}
