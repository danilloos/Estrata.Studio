/**
 * Queries do Projeto de Dosagem CBUQ (T-98 item 5). Escopo por PROJETO,
 * RLS `user_has_project` — mig 0058. Espelha lib/estudo_concreto/queries.ts.
 *
 * `teor_ligante_alvo`/`teor_rap_alvo`/`ligante_id` são mantidos pelo trigger
 * `fn_dosagem_recalc_teores` — nunca escritos diretamente aqui. A atualização
 * de componentes usa a estratégia replace (delete + reinsert), que dispara o
 * recomputo no banco.
 */

import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser, getActiveObraContext } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { buildComponentesInsert } from "./schema";
import { buildCurvaInsert, linhasParaCurva } from "./curva";
import type { DosagemListRow, DosagemDetalhe, DosagemFormValues } from "./schema";


const DOSAGEM_MASTER_COLUMNS =
  "id, numero, tipo_ligante, faixa, teor_ligante_alvo, teor_rap_alvo, mistura_tipo, status, ativo, aprovado_por, aprovado_em, justificativa";

export async function listDosagens(): Promise<DosagemListRow[]> {
  const supabase = await createServerClient();
  const { projetoId } = await getActiveObraContext();
  if (!projetoId) return [];

  const { data, error } = await supabase
    .from("projeto_dosagem")
    .select(DOSAGEM_MASTER_COLUMNS)
    .eq("project_id", projetoId)
    .order("numero", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[projeto_dosagem.listDosagens]");
    return [];
  }
  return (data ?? []) as unknown as DosagemListRow[];
}

export async function getDosagemById(id: string): Promise<DosagemDetalhe | null> {
  const supabase = await createServerClient();

  const { data: master, error: masterError } = await supabase
    .from("projeto_dosagem")
    .select(`${DOSAGEM_MASTER_COLUMNS}, temperatura_alvo, criado_em, project_id`)
    .eq("id", id)
    .maybeSingle();

  if (masterError || !master) {
    if (masterError) {
      logger.warn({ err: masterError }, "[projeto_dosagem.getDosagemById]");
    }
    return null;
  }

  const { data: comps, error: compsError } = await supabase
    .from("projeto_dosagem_componente")
    .select(
      "id, classe, ligante_id, material_petreo_id, percentual, origem_id, ordem"
    )
    .eq("dosagem_id", id)
    .order("ordem", { ascending: true });

  if (compsError) {
    logger.warn({ err: compsError }, "[projeto_dosagem.getDosagemById.componentes]");
    return null;
  }

  const { data: curvaRows, error: curvaError } = await supabase
    .from("projeto_dosagem_curva")
    .select("peneira, passante_pct")
    .eq("dosagem_id", id);

  // Erro ao ler a curva não vira "traço sem curva" em silêncio (DECISÃO-53 d).
  if (curvaError) {
    logger.warn({ err: curvaError }, "[projeto_dosagem.getDosagemById.curva]");
    return null;
  }

  return {
    ...(master as unknown as Omit<DosagemDetalhe, "componentes" | "curva">),
    componentes: (comps ?? []) as unknown as DosagemDetalhe["componentes"],
    curva: linhasParaCurva((curvaRows ?? []) as { peneira: string; passante_pct: number | string }[]),
  };
}

export async function createDosagem(
  values: DosagemFormValues
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  const { projetoId } = await getActiveObraContext();
  if (!tenantId || !projetoId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("projeto_dosagem")
    .insert({
      tenant_id: tenantId,
      project_id: projetoId,
      numero: values.numero,
      tipo_ligante: values.tipo_ligante,
      faixa: values.faixa ?? null,
      temperatura_alvo: values.temperatura_alvo ?? null,
      mistura_tipo: values.mistura_tipo ?? null,
      ativo: values.ativo,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[projeto_dosagem.createDosagem]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }

  const { error: compsError } = await supabase
    .from("projeto_dosagem_componente")
    .insert(buildComponentesInsert(values, data.id, tenantId));

  if (compsError) {
    logger.warn({ err: compsError }, "[projeto_dosagem.createDosagem.componentes]");
    return { error: "Falha ao salvar os componentes da dosagem." };
  }

  const curvaRows = buildCurvaInsert(values.curva, data.id, tenantId);
  if (curvaRows.length > 0) {
    const { error: curvaError } = await supabase.from("projeto_dosagem_curva").insert(curvaRows);
    if (curvaError) {
      logger.warn({ err: curvaError }, "[projeto_dosagem.createDosagem.curva]");
      return { error: MSG_CURVA };
    }
  }
  return { id: data.id };
}

export async function updateDosagem(
  id: string,
  values: DosagemFormValues
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return {
      ok: false,
      error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.",
    };
  }

  const { error } = await supabase
    .from("projeto_dosagem")
    .update({
      numero: values.numero,
      tipo_ligante: values.tipo_ligante,
      faixa: values.faixa ?? null,
      temperatura_alvo: values.temperatura_alvo ?? null,
      mistura_tipo: values.mistura_tipo ?? null,
      ativo: values.ativo,
    })
    .eq("id", id);

  if (error) {
    logger.warn({ err: error }, "[projeto_dosagem.updateDosagem]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }

  // Estratégia replace: apaga e reinsere — o trigger recomputa os teores.
  const { error: delError } = await supabase
    .from("projeto_dosagem_componente")
    .delete()
    .eq("dosagem_id", id)
    // T-114: defense in depth. A RLS já impede apagar componente de outro
    // tenant (confirmado em 2026-09-04); o `.eq` explícito evita que um DELETE
    // sem escopo próprio dependa só da policy. Barato porque `tenantId` já
    // está em mãos — é o mesmo usado no insert logo abaixo.
    .eq("tenant_id", tenantId);

  if (delError) {
    logger.warn({ err: delError }, "[projeto_dosagem.updateDosagem.delete]");
    return { ok: false, error: "Falha ao atualizar os componentes da dosagem." };
  }

  const { error: compsError } = await supabase
    .from("projeto_dosagem_componente")
    .insert(buildComponentesInsert(values, id, tenantId));

  if (compsError) {
    logger.warn({ err: compsError }, "[projeto_dosagem.updateDosagem.componentes]");
    return { ok: false, error: "Falha ao salvar os componentes da dosagem." };
  }

  // Curva de projeto (T-245): mesma estratégia replace; curva vazia apaga a anterior.
  const { error: curvaDelError } = await supabase
    .from("projeto_dosagem_curva")
    .delete()
    .eq("dosagem_id", id)
    .eq("tenant_id", tenantId);
  if (curvaDelError) {
    logger.warn({ err: curvaDelError }, "[projeto_dosagem.updateDosagem.curva.delete]");
    return { ok: false, error: MSG_CURVA };
  }
  const curvaRows = buildCurvaInsert(values.curva, id, tenantId);
  if (curvaRows.length > 0) {
    const { error: curvaError } = await supabase.from("projeto_dosagem_curva").insert(curvaRows);
    if (curvaError) {
      logger.warn({ err: curvaError }, "[projeto_dosagem.updateDosagem.curva]");
      return { ok: false, error: MSG_CURVA };
    }
  }
  return { ok: true };
}

/**
 * Atualiza status da dosagem (P4 — máquina de estados nova, ver
 * lib/projeto_dosagem/status.ts). Espelha `lib/lote/queries.ts::updateLoteStatus`.
 *
 * `aprovado_por`/`aprovado_em` são carimbados pelo banco só na transição pra
 * `aprovado` (trigger 0161; nunca resetados depois — snapshot de QUEM
 * aprovou fica mesmo depois de a dosagem virar obsoleta).
 */
export async function updateDosagemStatus(
  id: string,
  novoStatus: string,
  justificativa: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();

  const patch: Record<string, unknown> = {
    status: novoStatus,
    justificativa: justificativa?.trim() ? justificativa.trim() : null,
  };
  // T-272 F3 (0161): `aprovado_por`/`aprovado_em` são carimbados pelo trigger do banco; o que o app enviasse seria ignorado.

  const { data, error } = await supabase
    .from("projeto_dosagem")
    .update(patch)
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[projeto_dosagem.updateDosagemStatus]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  if (!data) {
    return { ok: false, error: "Dosagem não encontrada ou acesso negado." };
  }
  return { ok: true };
}

const MSG_CURVA = "Falha ao salvar a curva granulométrica de projeto.";

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado neste projeto.",
  duplicado: "Já existe uma dosagem com este número nesta concessão.",
  padrao: "Falha ao salvar dosagem.",
};
