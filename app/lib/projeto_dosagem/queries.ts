/**
 * Queries do Projeto de Dosagem CBUQ (T-98 item 5). Escopo por PROJETO,
 * RLS `user_has_project` — mig 0058. Espelha lib/estudo_concreto/queries.ts.
 *
 * `teor_ligante_alvo`/`teor_rap_alvo`/`ligante_id` são mantidos pelo trigger
 * `fn_dosagem_recalc_teores` — nunca escritos diretamente aqui. A atualização
 * de componentes usa a estratégia replace (delete + reinsert), que dispara o
 * recomputo no banco. Exceção: ligante e teor que não mudaram ficam na linha
 * deles, porque depois do primeiro lote o banco não deixa trocá-los (0250).
 */

import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser, getActiveObraContext } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { buildComponentesInsert } from "./schema";
import { buildCurvaInsert, linhasParaCurva } from "./curva";
import type { ComponenteInsertPayload, DosagemListRow, DosagemDetalhe, DosagemFormValues } from "./schema";
import { MSG_DOSAGEM_TEOR_TRAVADO } from "./status";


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

interface LiganteGravado {
  id: string;
  classe: string;
  ligante_id: string | null;
  percentual: number | string;
  origem_id: string | null;
  ordem: number;
}
const ehLigante = (c: { classe: string }) => c.classe === "CAP" || c.classe === "EMULSAO";
const MSG_COMPONENTES = "Falha ao salvar os componentes da dosagem.";
const erroComponentes = (erro: { message?: string }) => (erro.message === MSG_DOSAGEM_TEOR_TRAVADO ? MSG_DOSAGEM_TEOR_TRAVADO : MSG_COMPONENTES);

/**
 * Ligantes gravados quando ligante e teor continuam iguais (as linhas ficam); `null` quando mudaram e tudo é trocado.
 * Mudou e a receita já tem lote: recusa antes de gravar qualquer coisa. Receita sem ligante pode receber o primeiro.
 */
async function ligantesMantidos(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  id: string,
  novos: ComponenteInsertPayload[]
): Promise<{ ok: true; mantidos: LiganteGravado[] | null } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("projeto_dosagem_componente")
    .select("id, classe, ligante_id, percentual, origem_id, ordem")
    .eq("dosagem_id", id)
    .in("classe", ["CAP", "EMULSAO"])
    .order("ordem");
  if (error) {
    logger.warn({ err: error }, "[projeto_dosagem.updateDosagem.ligantes]");
    return { ok: false, error: MSG_COMPONENTES };
  }
  const atuais = (data ?? []) as LiganteGravado[];
  const iguais =
    atuais.length === novos.length &&
    atuais.every((a, i) => a.classe === novos[i].classe && a.ligante_id === novos[i].ligante_id && Number(a.percentual) === novos[i].percentual);
  if (iguais) return { ok: true, mantidos: atuais };
  if (atuais.length === 0) return { ok: true, mantidos: null };

  const trava = await supabase.rpc("dosagem_teor_travado", { p_dosagem: id });
  // Banco sem a 0250 não tem a trava.
  if (trava.error && !["42883", "PGRST202"].includes(trava.error.code)) {
    logger.warn({ err: trava.error }, "[projeto_dosagem.updateDosagem.trava]");
    return { ok: false, error: MSG_COMPONENTES };
  }
  return trava.data === true ? { ok: false, error: MSG_DOSAGEM_TEOR_TRAVADO } : { ok: true, mantidos: null };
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

  const componentes = buildComponentesInsert(values, id, tenantId);
  const ligantes = componentes.filter(ehLigante);
  const plano = await ligantesMantidos(supabase, id, ligantes);
  if (!plano.ok) return plano;
  const { mantidos } = plano;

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
  const apagar = supabase
    .from("projeto_dosagem_componente")
    .delete()
    .eq("dosagem_id", id)
    // T-114: defense in depth. A RLS já impede apagar componente de outro
    // tenant (confirmado em 2026-09-04); o `.eq` explícito evita que um DELETE
    // sem escopo próprio dependa só da policy. Barato porque `tenantId` já
    // está em mãos — é o mesmo usado no insert logo abaixo.
    .eq("tenant_id", tenantId);
  const { error: delError } = await (mantidos ? apagar.neq("classe", "CAP").neq("classe", "EMULSAO") : apagar);

  if (delError) {
    logger.warn({ err: delError }, "[projeto_dosagem.updateDosagem.delete]");
    return { ok: false, error: erroComponentes(delError) };
  }

  const inserir = mantidos ? componentes.filter((c) => !ehLigante(c)) : componentes;
  if (inserir.length > 0) {
    const { error: compsError } = await supabase.from("projeto_dosagem_componente").insert(inserir);
    if (compsError) {
      logger.warn({ err: compsError }, "[projeto_dosagem.updateDosagem.componentes]");
      return { ok: false, error: erroComponentes(compsError) };
    }
  }
  for (const [i, atual] of (mantidos ?? []).entries()) {
    const { origem_id, ordem } = ligantes[i];
    if (atual.origem_id === origem_id && atual.ordem === ordem) continue;
    const { error: ligError } = await supabase.from("projeto_dosagem_componente").update({ origem_id, ordem }).eq("id", atual.id).eq("tenant_id", tenantId);
    if (ligError) {
      logger.warn({ err: ligError }, "[projeto_dosagem.updateDosagem.ligante]");
      return { ok: false, error: MSG_COMPONENTES };
    }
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
