import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type {
  AnaliseInsertPayload,
  EtapaInsertPayload,
  EvidenciaStatusRow,
  EvidenciaUpsertPayload,
  JazidaAnaliseRow,
  JazidaDashboardRow,
  JazidaEtapaRow,
  JazidaEvidenciaRow,
  JazidaNcRow,
  NcInsertPayload,
} from "./schema";
import { etapaParaNumero } from "./schema";
import type { PontoEtapa } from "@/lib/jazida/schema";

/**
 * Queries do ciclo de vida da jazida (T-122a) — tabela `jazida_etapa`
 * (mig 0063) + leitura do status das evidências para o checklist.
 *
 * Tenant-scoped: o isolamento é da RLS (`current_tenant_id()`), as queries
 * não filtram tenant à mão. Jazida é tenant-wide, não obra-scoped.
 */

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — etapa liberada só pode ser alterada por admin do tenant.",
  duplicado: "Esta etapa já existe para a jazida. Feche a revisão atual antes de abrir outra.",
  padrao: "Falha ao salvar a etapa. Tente novamente; se persistir, contate o suporte.",
};

const ETAPA_COLS = `id, jazida_id, etapa, revisao, ativa, status, data_inicio,
   data_conclusao, responsavel, origem_dado, liberado_por, liberada_em, observacao`;

/**
 * Etapas ATIVAS da jazida (uma por etapa — o índice único parcial
 * `ux_jazida_etapa_ativa` garante). Revisões anteriores ficam com
 * `ativa=false` e vivem na trilha de auditoria, não nesta listagem.
 */
export async function listEtapasByJazida(jazidaId: string): Promise<JazidaEtapaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida_etapa")
    .select(ETAPA_COLS)
    .eq("jazida_id", jazidaId)
    .eq("ativa", true)
    .is("excluido_em", null)
    .order("etapa", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida_ciclo.listEtapasByJazida]");
    return [];
  }
  return data as unknown as JazidaEtapaRow[];
}

/**
 * Status das evidências por `item_key` — insumo do checklist automático.
 * Só leitura nesta fatia; a matriz editável é o T-122b.
 */
export async function listEvidenciaStatusByJazida(
  jazidaId: string
): Promise<EvidenciaStatusRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida_evidencia")
    .select("item_key, status")
    .eq("jazida_id", jazidaId)
    .is("excluido_em", null);

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida_ciclo.listEvidenciaStatusByJazida]");
    return [];
  }
  return data as unknown as EvidenciaStatusRow[];
}

/**
 * Gate de liberação: só admin do tenant pode congelar uma etapa como oficial
 * (RLS da mig 0063 barra o resto com 42501). A UI usa isto para ESCONDER o
 * botão — defesa em profundidade, não substituto da RLS.
 *
 * Falha silenciosa = false (deny by default), mesmo critério de
 * `ficha.resolveUserContext`.
 */
export async function isTenantAdmin(): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("is_tenant_admin");
  if (error) {
    logger.warn({ err: error }, "[jazida_ciclo.isTenantAdmin]");
    return false;
  }
  return Boolean(data);
}

export async function createEtapa(
  payload: EtapaInsertPayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { error: "Tenant não resolvido para o usuário." };

  const { data, error } = await supabase
    .from("jazida_etapa")
    .insert({
      ...payload,
      tenant_id: tenantId,
      responsavel: user.id,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[jazida_ciclo.createEtapa]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: (data as { id: string }).id };
}

export async function updateEtapa(
  id: string,
  payload: Omit<EtapaInsertPayload, "jazida_id" | "etapa">
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const { error } = await supabase
    .from("jazida_etapa")
    .update({
      status: payload.status,
      data_inicio: payload.data_inicio,
      data_conclusao: payload.data_conclusao,
      observacao: payload.observacao,
      atualizado_em: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) {
    logger.warn({ err: error }, "[jazida_ciclo.updateEtapa]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}

/**
 * Libera a etapa: carimba `liberado_por`/`liberada_em`, o que CONGELA a linha
 * para operadores (a policy `using` da mig 0063 passa a exigir admin).
 *
 * O update de um não-admin não estoura erro — a RLS simplesmente não casa
 * nenhuma linha (`with check` barra o próprio set). Por isso a query pede
 * o retorno das linhas afetadas e trata "0 linhas" como negativa explícita,
 * em vez de reportar sucesso silencioso.
 */
export async function liberarEtapa(id: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();

  const { data, error } = await supabase
    .from("jazida_etapa")
    .update({
      liberado_por: user.id,
      liberada_em: new Date().toISOString(),
      atualizado_em: new Date().toISOString(),
    })
    .eq("id", id)
    .is("liberada_em", null)
    .select("id");

  if (error) {
    logger.warn({ err: error }, "[jazida_ciclo.liberarEtapa]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  if (!data || (data as unknown[]).length === 0) {
    return {
      ok: false,
      error: "Etapa não liberada — só admin do tenant libera, e apenas uma vez.",
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Matriz de evidências (T-122b) — `jazida_evidencia`, member-wide (sem gate
// de liberação, ao contrário de `jazida_etapa`).
// ---------------------------------------------------------------------------

const EVIDENCIA_COLS = "id, jazida_id, item_key, status, origem_status, rastreabilidade, observacao";

export async function listEvidenciasByJazida(jazidaId: string): Promise<JazidaEvidenciaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida_evidencia")
    .select(EVIDENCIA_COLS)
    .eq("jazida_id", jazidaId)
    .is("excluido_em", null);

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida_ciclo.listEvidenciasByJazida]");
    return [];
  }
  return data as unknown as JazidaEvidenciaRow[];
}

/**
 * Grava o status de 1 item da matriz. `upsert` nativo (não o padrão
 * lookup+insert/update de `updateEtapa`) porque `jazida_evidencia` tem
 * `unique(jazida_id, item_key)` de verdade — o bug do T-134 nasceu de
 * reimplementar upsert à mão com o operador errado, evitado aqui usando o
 * mecanismo do banco.
 */
export async function upsertEvidencia(
  payload: EvidenciaUpsertPayload
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { ok: false, error: "Tenant não resolvido para o usuário." };

  const { error } = await supabase.from("jazida_evidencia").upsert(
    {
      ...payload,
      tenant_id: tenantId,
      origem_status: "campo",
      criado_por: user.id,
      atualizado_em: new Date().toISOString(),
    },
    { onConflict: "jazida_id,item_key" }
  );

  if (error) {
    logger.warn({ err: error }, "[jazida_ciclo.upsertEvidencia]");
    return { ok: false, error: "Falha ao salvar a evidência. Tente novamente." };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Não conformidades (T-122b) — `jazida_nc`, member-wide.
// ---------------------------------------------------------------------------

const NC_COLS = "id, jazida_id, severidade, item_key, descricao, status, justificativa, rastreabilidade";

export async function listNcsByJazida(jazidaId: string): Promise<JazidaNcRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida_nc")
    .select(NC_COLS)
    .eq("jazida_id", jazidaId)
    .is("excluido_em", null)
    .order("criado_em", { ascending: false });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida_ciclo.listNcsByJazida]");
    return [];
  }
  return data as unknown as JazidaNcRow[];
}

export async function createNc(
  payload: NcInsertPayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { error: "Tenant não resolvido para o usuário." };

  const { data, error } = await supabase
    .from("jazida_nc")
    .insert({ ...payload, tenant_id: tenantId, criado_por: user.id })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[jazida_ciclo.createNc]");
    return { error: "Falha ao registrar a NC. Tente novamente." };
  }
  return { id: (data as { id: string }).id };
}

export async function updateNc(
  id: string,
  jazidaId: string,
  payload: Omit<NcInsertPayload, "jazida_id">
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const { error } = await supabase
    .from("jazida_nc")
    .update({
      severidade: payload.severidade,
      item_key: payload.item_key,
      descricao: payload.descricao,
      status: payload.status,
      justificativa: payload.justificativa,
      rastreabilidade: payload.rastreabilidade,
      atualizado_em: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("jazida_id", jazidaId);

  if (error) {
    logger.warn({ err: error }, "[jazida_ciclo.updateNc]");
    return { ok: false, error: "Falha ao atualizar a NC. Tente novamente." };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Análise de viabilidade (T-123) — `jazida_analise`, admin-only (cadastro-
// mestre, mesmo espírito de `jazida_write` 0042).
// ---------------------------------------------------------------------------

const ANALISE_COLS = `id, jazida_id, revisao, nota, nota_detalhe, conclusao_viabilidade,
   status_tecnico, confianca, uso_indicado, acao_recomendada, ins_ref,
   sugestao_automatica, parecer, validado_por, validado_em`;

export async function getAnaliseAtiva(jazidaId: string): Promise<JazidaAnaliseRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida_analise")
    .select(ANALISE_COLS)
    .eq("jazida_id", jazidaId)
    .eq("ativa", true)
    .is("excluido_em", null)
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[jazida_ciclo.getAnaliseAtiva]");
    return null;
  }
  return (data as unknown as JazidaAnaliseRow) ?? null;
}

/**
 * Nova revisão da análise: desativa a atual (se houver) e insere a próxima
 * — mesma mecânica de `jazida_etapa` (índice único parcial `ativa=true`).
 * Sem "congelamento" como o gate de liberação da etapa: toda análise nova é
 * sempre uma revisão nova, nunca edição da anterior (histórico de revisões
 * conflitantes é dado que o motor T-120 usa em tetos futuros).
 *
 * `validado_por`/`validado_em` são carimbados aqui — salvar a análise
 * JÁ É o ato de validação humana (o form não permite salvar sem parecer,
 * ver `ANALISE_FORM_SCHEMA`).
 */
export async function createAnalise(
  payload: AnaliseInsertPayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { error: "Tenant não resolvido para o usuário." };

  const { data: ultima } = await supabase
    .from("jazida_analise")
    .select("revisao")
    .eq("jazida_id", payload.jazida_id)
    .order("revisao", { ascending: false })
    .limit(1)
    .maybeSingle();

  const proximaRevisao = (Number((ultima as { revisao?: number } | null)?.revisao) || 0) + 1;

  await supabase
    .from("jazida_analise")
    .update({ ativa: false })
    .eq("jazida_id", payload.jazida_id)
    .eq("ativa", true);

  const { data, error } = await supabase
    .from("jazida_analise")
    .insert({
      ...payload,
      tenant_id: tenantId,
      revisao: proximaRevisao,
      ativa: true,
      validado_por: user.id,
      validado_em: new Date().toISOString(),
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[jazida_ciclo.createAnalise]");
    return { error: "Falha ao salvar a análise. Tente novamente." };
  }
  return { id: (data as { id: string }).id };
}

// ---------------------------------------------------------------------------
// Dashboard gerencial (T-124) — junta `jazida` + análise ativa + etapa mais
// avançada em memória (3 queries paralelas, mesmo padrão de
// `listPontosByJazida`/`listPontoFotos` — nenhuma FK entre `jazida` e as
// tabelas do ciclo de vida justifica um join SQL aqui).
// ---------------------------------------------------------------------------

export async function listJazidasDashboard(): Promise<JazidaDashboardRow[]> {
  const supabase = await createServerClient();

  const { data: jazidas, error } = await supabase
    .from("jazida")
    .select("id, codigo, nome_curto, municipio, uf, rodovia, latitude, longitude")
    .eq("ativo", true)
    .order("codigo", { ascending: true });

  if (error || !jazidas) {
    if (error) logger.warn({ err: error }, "[jazida_ciclo.listJazidasDashboard]");
    return [];
  }
  if (jazidas.length === 0) return [];

  const jazidaIds = (jazidas as { id: string }[]).map((j) => j.id);

  const [{ data: analises }, { data: etapas }] = await Promise.all([
    supabase
      .from("jazida_analise")
      .select("jazida_id, nota, conclusao_viabilidade, status_tecnico, acao_recomendada")
      .in("jazida_id", jazidaIds)
      .eq("ativa", true)
      .is("excluido_em", null),
    supabase
      .from("jazida_etapa")
      .select("jazida_id, etapa")
      .in("jazida_id", jazidaIds)
      .eq("ativa", true)
      .is("excluido_em", null),
  ]);

  const analisePorJazida = new Map(
    ((analises ?? []) as { jazida_id: string }[]).map((a) => [a.jazida_id, a])
  );

  // Uma jazida pode ter várias etapas ativas simultâneas (1 por etapa) —
  // a "atual" é a mais avançada numericamente.
  const etapaMaisAvancadaPorJazida = new Map<string, PontoEtapa>();
  for (const e of (etapas ?? []) as { jazida_id: string; etapa: PontoEtapa }[]) {
    const atual = etapaMaisAvancadaPorJazida.get(e.jazida_id);
    if (!atual || etapaParaNumero(e.etapa) > etapaParaNumero(atual)) {
      etapaMaisAvancadaPorJazida.set(e.jazida_id, e.etapa);
    }
  }

  return (jazidas as JazidaDashboardRow[]).map((j) => {
    const analise = analisePorJazida.get(j.id) as
      | { nota: number | null; conclusao_viabilidade: JazidaDashboardRow["conclusao_viabilidade"]; status_tecnico: JazidaDashboardRow["status_tecnico"]; acao_recomendada: JazidaDashboardRow["acao_recomendada"] }
      | undefined;
    return {
      ...j,
      etapa_atual: etapaMaisAvancadaPorJazida.get(j.id) ?? null,
      nota: analise?.nota ?? null,
      conclusao_viabilidade: analise?.conclusao_viabilidade ?? null,
      status_tecnico: analise?.status_tecnico ?? null,
      acao_recomendada: analise?.acao_recomendada ?? null,
    };
  });
}
