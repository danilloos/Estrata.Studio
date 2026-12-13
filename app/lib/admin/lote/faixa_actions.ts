"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";
import { erroDeCampo } from "@/lib/form/field-errors";
import { faixaLoteFormSchema } from "../schema";
import { NEGADO, type AdminActionState } from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { rodoviaExisteNaMalha } from "@/lib/malha/queries";

/**
 * Faixas de malha dos lotes (T-169 f5, etapa Lotes do wizard). Spec
 * §T-169-Malha §3.2 e §4.
 *
 * Invariante de `../_shared.ts`: o lote alvo precisa ser visível pelo client
 * RLS; `tenant_id` vem do contexto e `projeto_id` vem do LOTE — nunca do
 * formulário. A sobreposição é barrada pelo banco (EXCLUDE na mesma
 * numeração + trigger no leito coincidente, mig 0082), inclusive para o
 * service_role; aqui só traduzimos o erro.
 */
export async function adicionarFaixaLoteAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return NEGADO;

  const parsed = faixaLoteFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);
  const faixa = parsed.data;

  const supabase = await createServerClient();
  const { data: lote } = await supabase
    .from("lote_concessao")
    .select("id, projeto_id")
    .eq("id", faixa.lote_concessao_id)
    .maybeSingle();
  if (!lote) return NEGADO;

  if (!(await rodoviaExisteNaMalha(supabase, lote.projeto_id as string, faixa.rodovia))) {
    return {
      ok: false,
      error: "Rodovia fora da malha.",
      fieldErrors: { rodovia: `${faixa.rodovia} não existe na malha desta concessão.` },
    };
  }

  const { error } = await createAdminClient().from("lote_faixa").insert({
    tenant_id: ctx!.tenantId,
    projeto_id: lote.projeto_id,
    lote_concessao_id: lote.id,
    rodovia: faixa.rodovia,
    km_inicial: faixa.km_inicial,
    km_final: faixa.km_final,
    criado_por: ctx!.userId,
  });

  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "23P01") {
      return {
        ok: false,
        error: "Trecho sobreposto.",
        fieldErrors: {
          km_inicial: "Parte deste trecho já pertence a outro lote (ou a outra faixa). As fatias não podem se sobrepor.",
        },
      };
    }
    logger.error({ err: error }, "[admin.adicionarFaixaLoteAction]");
    return { ok: false, error: "Falha ao gravar a faixa. Tente novamente." };
  }

  revalidatePath("/admin/implantacao");
  return { ok: true };
}

export async function removerFaixaLoteAction(faixaId: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!z.string().guid().safeParse(faixaId).success) return NEGADO;

  const supabase = await createServerClient();
  const { data: faixa } = await supabase.from("lote_faixa").select("id").eq("id", faixaId).maybeSingle();
  if (!faixa) return NEGADO;

  const { error } = await createAdminClient().from("lote_faixa").delete().eq("id", faixaId);
  if (error) {
    logger.error({ err: error }, "[admin.removerFaixaLoteAction]");
    return { ok: false, error: "Falha ao remover a faixa. Tente novamente." };
  }

  revalidatePath("/admin/implantacao");
  return { ok: true };
}
