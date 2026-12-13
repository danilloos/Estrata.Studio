"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { geometriaParam } from "@/lib/db/sql-builder";
import { logger } from "@/lib/logger";
import { erroDeCampo } from "@/lib/form/field-errors";
import { segmentoWizardFormSchema } from "../schema";
import { NEGADO, type AdminActionState } from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { derivarGeometriaFaixa } from "@/lib/malha/geometria";

/**
 * Segmentos do wizard (T-169 f7, etapa Segmentos) — grava `trecho` (rótulo
 * "Segmento" desde a T-166) COM geometria derivada da malha: §5 — "o usuário
 * digita rodovia+km, nunca coordenada". `latitude`/`longitude`/`geom`
 * (NOT NULL em `trecho`) saem do marco mais próximo do km inicial
 * (`malha_ponto`); `geom_trecho` sai da linha do intervalo (`malha_linha`) —
 * null em intervalo < 100 m (a coluna é nullable; o ponto basta).
 * Intervalo sem marcos visíveis = erro de campo, não trecho oco.
 */
export async function criarSegmentoWizardAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return NEGADO;

  const parsed = segmentoWizardFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);
  const seg = parsed.data;

  const supabase = await createServerClient();
  const { data: obra } = await supabase
    .from("obra")
    .select("id, projeto_id, tenant_id")
    .eq("id", seg.obra_id)
    .maybeSingle();
  if (!obra) return NEGADO;

  const geometria = await derivarGeometriaFaixa(
    supabase,
    obra.projeto_id as string,
    seg.rodovia,
    seg.km_inicial,
    seg.km_final
  );
  if (!geometria.ponto || geometria.latitude === null || geometria.longitude === null) {
    return {
      ok: false,
      error: "Não há malha cadastrada neste intervalo.",
      fieldErrors: { km_inicial: "Nenhum marco da malha entre o km inicial e o final informados." },
    };
  }

  const { error } = await createAdminClient().from("trecho").insert({
    tenant_id: obra.tenant_id, // o da obra lida, não o da sessão (master admin operando outro tenant)
    obra_id: obra.id,
    tipo: "linear",
    rodovia: seg.rodovia,
    km_inicial: seg.km_inicial,
    km_final: seg.km_final,
    sentido: seg.sentido,
    pista: seg.pista,
    faixa: seg.faixa,
    latitude: geometria.latitude,
    longitude: geometria.longitude,
    geom: geometriaParam(geometria.ponto),
    geom_trecho: geometriaParam(geometria.linha),
    criado_por: ctx!.userId,
  });

  if (error) {
    logger.error({ err: error }, "[admin.criarSegmentoWizardAction]");
    return { ok: false, error: "Falha ao gravar o segmento. Tente novamente." };
  }

  revalidatePath("/admin/implantacao");
  return { ok: true };
}

/**
 * Tabelas que apontam para `trecho` (FKs medidas 2026-09-27: 5 `restrict` +
 * `segmento` cascade). Soft-delete não passa pelo FK — então a guarda é aqui:
 * segmento com lançamentos não some da tela, senão esconde dado de campo.
 */
const DEPENDENTES_DO_TRECHO = [
  "aplicacao_cbuq",
  "producao_etapa",
  "ensaio_campo",
  "pavimento_dimensionamento",
  "fresagem_registro",
  "segmento",
] as const;

/** Arquivar segmento = soft-delete (`trecho.excluido_em`), nunca DELETE físico. */
export async function removerSegmentoWizardAction(trechoId: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!z.string().guid().safeParse(trechoId).success) return NEGADO;

  const supabase = await createServerClient();
  const { data: trecho } = await supabase
    .from("trecho")
    .select(["id", ...DEPENDENTES_DO_TRECHO.map((t) => `${t}(count)`)].join(", "))
    .eq("id", trechoId)
    .maybeSingle();
  if (!trecho) return NEGADO;

  const contagens = trecho as unknown as Record<string, { count: number }[] | undefined>;
  if (DEPENDENTES_DO_TRECHO.some((t) => (contagens[t]?.[0]?.count ?? 0) > 0)) {
    return {
      ok: false,
      error: "Este segmento já tem lançamentos (aplicação, produção, ensaio, pavimento, fresagem ou subdivisão) e não pode ser removido.",
    };
  }

  const { error } = await createAdminClient()
    .from("trecho")
    .update({ excluido_em: new Date().toISOString() })
    .eq("id", trechoId);

  if (error) {
    logger.error({ err: error }, "[admin.removerSegmentoWizardAction]");
    return { ok: false, error: "Falha ao remover o segmento. Tente novamente." };
  }

  revalidatePath("/admin/implantacao");
  return { ok: true };
}
