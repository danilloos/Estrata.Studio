import "server-only";
import { logger } from "@/lib/logger";
import { NOME_PRODUTO } from "@/lib/brand";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { papelVeRelatorios } from "@/lib/admin/schema";
import {
  efeitoDatasParaTransicao,
  filtroJanelaKanban,
  validarTransicaoComDatas,
  type TarefaOrigemTipo,
} from "@/lib/domain/tarefa";
import type {
  MembroObraOption,
  TarefaAtribuicaoRow,
  TarefaComentarioRow,
  TarefaDetalhe,
  TarefaFiltros,
  TarefaMinhaRow,
  TarefaObraRow,
  TarefaSubtarefaRow,
  TarefaTimelineEvent,
  TarefaFormValues,
} from "./schema";
import { caminhoInternoOuNull } from "./schema";
import { notificarAtribuicaoTarefa } from "@/lib/notifications/templates";
import { classificarErroBanco } from "@/lib/db/erro";
import { translatePgError, type NcAnterior, type TarefaWriteResult } from "./_shared";

const NC_TERMINADAS = ["encerrada", "cancelada"];
const NC_TERMINADAS_FILTRO = `(${NC_TERMINADAS.join(",")})`;
import { atribuicaoNcRecusada } from "./nc/atribuicao";
import { hojeLocal } from "@/lib/domain/format";

/**
 * Núcleo de Tarefa (T-63 — kanban online-only v1): leituras + CRUD.
 *
 * Fica na raiz do módulo, como `lib/mapas/queries.ts` faz em relação a
 * `lib/mapas/camadas_analiticas/`. Os sub-domínios que nasceram em cima dele
 * saíram daqui na fatia 2 do T-53: `nc/` (NC automática), `subtarefa/`,
 * `comentario/` (chat + @menção) e `card_lote/` (card de saída de lote).
 *
 * `createTarefa` é exportada e consumida por `nc/` e `card_lote/` — a
 * idempotência dela (índice único parcial da 0024 por
 * `tenant+obra+origem_tipo+origem_id`) é o que garante que promoter rodando
 * duas vezes não duplica card.
 *
 * RLS (migration 0024) faz o isolamento: `vw_minhas_tarefas` filtra por
 * atribuição ativa do caller; `vw_tarefas_obra` mostra o que o caller pode
 * ver (atribuídas + geridas). Escrita via tabela base.
 *
 * Padrão (espelha lib/ensaio_campo/queries.ts): retorna vazio em erro de
 * leitura (logger.warn); escritas devolvem resultado discriminado.
 */

// ----------------------------------------------------------------------------
// Leituras
// ----------------------------------------------------------------------------

/**
 * Kanban escopo Pessoal — atribuídas ao caller (view filtra por auth.uid()).
 *
 * T-49: `.or(filtroJanelaKanban())` traz todas as acionáveis (qualquer idade)
 * + as terminais dos últimos 90 dias. Paginação posicional não serve aqui —
 * fatiaria no meio das colunas, e a página calcula o contador de ativas em
 * cima do conjunto todo.
 */
export async function listMinhasTarefas(): Promise<TarefaMinhaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("vw_minhas_tarefas")
    .select("*")
    .or(filtroJanelaKanban())
    .order("posicao", { ascending: true })
    .order("criado_em", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[tarefa.listMinhasTarefas]");
    return [];
  }
  return (data ?? []) as TarefaMinhaRow[];
}

/**
 * Kanban escopo Obra — o que o caller enxerga da obra (RLS decide:
 * atribuídos veem as deles; gestores/criadores veem tudo).
 */
export async function listTarefasObra(
  obraId: string,
  filtros?: Partial<TarefaFiltros>
): Promise<TarefaObraRow[]> {
  const supabase = await createServerClient();
  let q = supabase
    .from("vw_tarefas_obra")
    .select("*")
    .eq("obra_id", obraId)
    .or(filtroJanelaKanban()); // T-49 — ver racional em `filtroJanelaKanban`
  if (filtros?.origem && filtros.origem !== "todas") {
    q = q.eq("origem_tipo", filtros.origem);
  }
  const { data, error } = await q
    .order("posicao", { ascending: true })
    .order("criado_em", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[tarefa.listTarefasObra]");
    return [];
  }
  return (data ?? []) as TarefaObraRow[];
}

/** Badge do nav + card Home: count de abertas+em_andamento atribuídas ao user. */
export async function countTarefasAtivasUsuario(): Promise<number> {
  const supabase = await createServerClient();
  const { count, error } = await supabase
    .from("vw_minhas_tarefas")
    .select("id", { count: "exact", head: true })
    .in("status", ["aberta", "em_andamento"]);
  if (error) {
    logger.warn({ err: error }, "[tarefa.countTarefasAtivasUsuario]");
    return 0;
  }
  return count ?? 0;
}

/** Detalhe: tarefa + atribuições (com nomes) + timeline da auditoria. */
export async function getTarefaById(
  tarefaId: string
): Promise<TarefaDetalhe | null> {
  const supabase = await createServerClient();
  const { data: tarefa, error } = await supabase
    .from("tarefa")
    .select("*")
    .eq("id", tarefaId)
    .is("excluido_em", null)
    .maybeSingle();
  if (error || !tarefa) {
    logger.warn({ err: error }, "[tarefa.getTarefaById]");
    return null;
  }

  // Atribuições com nome — user_id join app_user via 2ª query (padrão 2-query
  // client-side join do repo; tarefa_atribuicao não tem FK reversa amigável).
  const { data: atribData, error: atribError } = await supabase
    .from("tarefa_atribuicao")
    .select("user_id, papel, atribuido_por, criado_em, removido_em")
    .eq("tarefa_id", tarefaId);
  if (atribError) {
    logger.warn({ err: atribError }, "[tarefa.getTarefaById.atribuicoes]");
  }
  const userIds = (atribData ?? []).map((a) => a.user_id as string);
  const nomes = new Map<string, { nome: string; email: string }>();
  if (userIds.length > 0) {
    const { data: users } = await supabase
      .from("app_user")
      .select("id, nome, email")
      .in("id", userIds);
    for (const u of users ?? []) {
      nomes.set(u.id as string, {
        nome: (u.nome as string) ?? "",
        email: (u.email as string) ?? "",
      });
    }
  }
  const atribuicoes: TarefaAtribuicaoRow[] = (atribData ?? []).map((a) => ({
    user_id: a.user_id as string,
    nome: nomes.get(a.user_id as string)?.nome ?? "(user removido)",
    email: nomes.get(a.user_id as string)?.email ?? "",
    papel: a.papel as string,
    atribuido_por: (a.atribuido_por as string | null) ?? null,
    criado_em: a.criado_em as string,
    removido_em: (a.removido_em as string | null) ?? null,
  }));

  // Timeline — auditoria da tarefa (trg_audit_tarefa, migration 0024).
  const { data: tl, error: tlError } = await supabase
    .from("auditoria")
    .select("ts, user_id, acao, antes, depois")
    .eq("entidade_tipo", "tarefa")
    .eq("entidade_id", tarefaId)
    .order("ts", { ascending: false })
    .limit(50);
  if (tlError) {
    logger.warn({ err: tlError }, "[tarefa.getTarefaById.timeline]");
  }
  const tlIds = [...new Set((tl ?? []).map((e) => e.user_id as string | null).filter((x): x is string => !!x))];
  const tlNomes = new Map<string, string>();
  if (tlIds.length > 0) {
    const { data: tlUsers } = await supabase.from("app_user").select("id, nome").in("id", tlIds);
    for (const u of tlUsers ?? []) tlNomes.set(u.id as string, (u.nome as string) ?? "");
  }
  const timeline: TarefaTimelineEvent[] = (tl ?? []).map((e) => ({
    ts: e.ts as string,
    user_id: (e.user_id as string | null) ?? null,
    autor_nome: tlNomes.get(e.user_id as string) || null,
    acao: e.acao as string,
    antes: (e.antes as Record<string, unknown> | null) ?? null,
    depois: (e.depois as Record<string, unknown> | null) ?? null,
  }));

  // Sub-tarefas (rework 0043) — checklist ordenado.
  const { data: subtData, error: subtError } = await supabase
    .from("tarefa_subtarefa")
    .select(
      "id, tarefa_id, ordem, titulo, concluida, concluida_por, concluida_em, criado_por"
    )
    .eq("tarefa_id", tarefaId)
    .is("excluido_em", null)
    .order("ordem", { ascending: true });
  if (subtError) {
    logger.warn({ err: subtError }, "[tarefa.getTarefaById.subtarefas]");
  }
  const subtarefas: TarefaSubtarefaRow[] = (subtData ?? []) as unknown as TarefaSubtarefaRow[];

  // Comentários (rework 0043) — chat com autor (nome via 2-query join).
  const { data: comData, error: comError } = await supabase
    .from("tarefa_comentario")
    .select("id, tarefa_id, autor, conteudo, criado_em")
    .eq("tarefa_id", tarefaId)
    .is("excluido_em", null)
    .order("criado_em", { ascending: true })
    .limit(200);
  if (comError) {
    logger.warn({ err: comError }, "[tarefa.getTarefaById.comentarios]");
  }
  const autorIds = [...new Set((comData ?? []).map((c) => c.autor as string))];
  const autorMap = new Map<string, { nome: string | null; email: string | null }>();
  if (autorIds.length > 0) {
    const { data: usuarios } = await supabase
      .from("app_user")
      .select("id, nome, email")
      .in("id", autorIds);
    for (const u of usuarios ?? []) {
      autorMap.set(u.id as string, {
        nome: (u.nome as string) ?? null,
        email: (u.email as string) ?? null,
      });
    }
  }
  const comentarios: TarefaComentarioRow[] = (comData ?? []).map((c) => ({
    id: c.id as string,
    tarefa_id: c.tarefa_id as string,
    autor: c.autor as string,
    autor_nome: autorMap.get(c.autor as string)?.nome ?? null,
    autor_email: autorMap.get(c.autor as string)?.email ?? null,
    conteudo: c.conteudo as string,
    criado_em: c.criado_em as string,
  }));

  return {
    tarefa: tarefa as unknown as TarefaMinhaRow,
    atribuicoes,
    subtarefas,
    comentarios,
    timeline,
  };
}

/** Membros da obra p/ typeahead (projeto_membership join app_user). */
export async function listMembrosObra(
  obraId: string
): Promise<MembroObraOption[]> {
  const supabase = await createServerClient();
  // obra → projeto_id → membership (2-query join, padrão do repo)
  const { data: obra } = await supabase
    .from("obra")
    .select("projeto_id")
    .eq("id", obraId)
    .maybeSingle();
  if (!obra?.projeto_id) return [];
  const { data, error } = await supabase
    .from("projeto_membership")
    .select("user_id, role, app_user!inner(nome, email, is_tenant_admin)")
    .eq("projeto_id", obra.projeto_id as string)
    .order("nome", { foreignTable: "app_user", ascending: true });
  if (error) {
    logger.warn({ err: error }, "[tarefa.listMembrosObra]");
    return [];
  }
  // PostgREST tipa embeds como array (has-many no genérico) — normalizar.
  const rows = (data ?? []) as unknown as Array<{
    user_id: string;
    role: string;
    app_user:
      | { nome: string; email: string; is_tenant_admin?: boolean }
      | Array<{ nome: string; email: string; is_tenant_admin?: boolean }>;
  }>;
  return rows.map((m) => {
    const u = Array.isArray(m.app_user) ? m.app_user[0] : m.app_user;
    return {
      user_id: m.user_id,
      nome: u?.nome ?? "",
      email: u?.email ?? "",
      role: m.role,
      // Mesma regra de `podeVerRelatorios`: admin do cliente ou papel de PAPEIS_VER_RELATORIOS.
      ve_relatorios: u?.is_tenant_admin === true || papelVeRelatorios(m.role),
    };
  });
}

// ----------------------------------------------------------------------------
// Escritas
// ----------------------------------------------------------------------------


/**
 * Cria tarefa + atribuições. Usado pelo form manual E pelo promoter
 * (origem != manual → upsert idempotente no unique parcial da 0024).
 */
export async function createTarefa(args: {
  obraId: string;
  values: TarefaFormValues;
  origem?: { tipo: TarefaOrigemTipo; id?: string; href?: string; tituloSugerido?: string };
  criadoPor: string;
}): Promise<TarefaWriteResult> {
  const { obraId, values, origem, criadoPor } = args;
  const supabase = await createServerClient();
  const tenantId = await resolveTenantId(supabase, criadoPor);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  // Campo: NC só vai para quem vê relatórios (tarefa comum não tem essa regra).
  const uidsAtribuidos = [...values.responsaveis, ...values.apoios];
  if (origem?.tipo === "nc" && uidsAtribuidos.length > 0) {
    const recusa = atribuicaoNcRecusada(await listMembrosObra(obraId), uidsAtribuidos);
    if (recusa) return { ok: false, error: recusa };
  }

  const payload = {
    tenant_id: tenantId,
    obra_id: obraId,
    titulo:
      origem?.tituloSugerido && values.titulo === ""
        ? origem.tituloSugerido
        : values.titulo,
    descricao: values.descricao || null,
    prioridade: values.prioridade,
    origem_tipo: origem?.tipo ?? "manual",
    origem_id: origem?.id ?? null,
    origem_href: caminhoInternoOuNull(origem?.href),
    data_inicio_planejada: values.data_inicio_planejada || null,
    data_fim_planejada: values.data_fim_planejada || null,
    criado_por: criadoPor,
  };

  // Idempotência do promoter: unique parcial (tenant, obra, origem_tipo,
  // origem_id) — índice PARCIAL (where origem_id is not null and excluido_em
  // is null) não casa com `ON CONFLICT (colunas)` de um upsert simples
  // (Postgres exige o mesmo predicado WHERE no ON CONFLICT, que o
  // PostgREST/supabase-js não expõe). Select-then-insert-or-reuse manual,
  // mesmo padrão já usado em `salvarPlanoControleAction`/`createPeriodoMedicao`
  // — achado real no passe visual da Fase 3 (não reproduzia em teste
  // mockado, só contra Postgres de verdade).
  const temOrigem = Boolean(origem?.id);
  const ehNc = origem?.tipo === "nc" && temOrigem;

  // Tarefa da origem que ainda vale: para NC, só a que não terminou (encerrada e
  // cancelada ficam no histórico e não seguram a origem; o índice único também as ignora).
  const buscarExistente = async () => {
    let q = supabase
      .from("tarefa")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("obra_id", obraId)
      .eq("origem_tipo", origem!.tipo)
      .eq("origem_id", origem!.id as string)
      .is("excluido_em", null);
    if (ehNc) q = q.not("etapa_nc", "in", NC_TERMINADAS_FILTRO);
    const { data: existente } = await q.maybeSingle();
    return existente ? (existente.id as string) : null;
  };

  const reaproveitar = async (reuso: string): Promise<TarefaWriteResult> => {
    const reusoSync = await syncAtribuicoes(supabase, reuso, tenantId, criadoPor, values);
    if (reusoSync.erro) return { ok: false, error: reusoSync.erro };
    if (reusoSync.novas.length > 0) {
      await enviarEmailsAtribuicao({
        tarefaId: reuso,
        tarefaTitulo: payload.titulo as string,
        obraId,
        atribuidorId: criadoPor,
        novas: reusoSync.novas,
      });
    }
    return ehNc ? { ok: true, id: reuso, reaproveitada: true } : { ok: true, id: reuso };
  };

  if (temOrigem) {
    const reuso = await buscarExistente();
    if (reuso) return reaproveitar(reuso);
  }

  // NC cuja origem já teve NC terminada: a nova nasce ligada à última, salvo
  // cancelada com as mesmas medidas na ficha (nada mudou, nada a abrir).
  let anterior: NcAnterior | undefined;
  if (ehNc) {
    const { data: ultima } = await supabase
      .from("tarefa")
      .select("id, numero, etapa_nc, tarefa_nc:tarefa_nc!tarefa_nc_tarefa_id_fkey(ficha_medidas_hash)")
      .eq("tenant_id", tenantId)
      .eq("obra_id", obraId)
      .eq("origem_tipo", "nc")
      .eq("origem_id", origem!.id as string)
      .is("excluido_em", null)
      .in("etapa_nc", NC_TERMINADAS)
      .order("criado_em", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (ultima) {
      const etapa = ultima.etapa_nc as NcAnterior["etapa"];
      const nova: NcAnterior = { id: ultima.id as string, numero: (ultima.numero as string | null) ?? null, etapa };
      anterior = nova;
      const ext = ultima.tarefa_nc as unknown;
      const guardado = (Array.isArray(ext) ? ext[0] : ext) as { ficha_medidas_hash?: string | null } | null;
      if (etapa === "cancelada" && guardado?.ficha_medidas_hash) {
        // 0230: o banco compara com a marca certa de cada NC (a nova cobre o cabeçalho da ficha; a de antes da 0230 segue
        // com a fórmula antiga). Erro na comparação: na dúvida abre outra NC (nada fica sem tratamento).
        const { data: mudou, error: mudouErr } = await supabase.rpc("nc_ficha_mudou_desde_cancelamento", { p_nc: nova.id });
        if (!mudouErr && mudou === false) return { ok: true, id: nova.id, ignorada: true, anterior: nova };
        // Aplicativo novo antes do banco novo: a função ainda não existe, vale a comparação de antes.
        if (mudouErr && classificarErroBanco(mudouErr) === "funcao_inexistente") {
          const { data: atual } = await supabase.rpc("ficha_medidas_hash", { p_ficha: origem!.id as string });
          if (atual === guardado.ficha_medidas_hash) return { ok: true, id: nova.id, ignorada: true, anterior: nova };
        }
      }
    }
  }

  const { data, error } = await supabase
    .from("tarefa")
    .insert(payload)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    // Duas reprovações ao mesmo tempo: a outra abriu a NC primeiro; esta reaproveita.
    if (ehNc && error && classificarErroBanco(error) === "duplicado") {
      const venceu = await buscarExistente();
      if (venceu) return reaproveitar(venceu);
    }
    return {
      ok: false,
      error: translatePgError(error, "Falha ao criar tarefa."),
    };
  }
  const tarefaId = data.id as string;

  // Atribuições (responsáveis + apoios) — idempotentes na PK composta.
  const sync = await syncAtribuicoes(supabase, tarefaId, tenantId, criadoPor, values);
  if (sync.erro) return { ok: false, error: sync.erro };
  if (sync.novas.length > 0) {
    await enviarEmailsAtribuicao({
      tarefaId,
      tarefaTitulo: payload.titulo as string,
      obraId,
      atribuidorId: criadoPor,
      novas: sync.novas,
    });
  }

  return anterior ? { ok: true, id: tarefaId, anterior } : { ok: true, id: tarefaId };
}


/**
 * Substitui o conjunto de atribuições ativas (responsaveis→papel, apoios→apoio).
 * Retorna as atribuições NOVAS (antes sem linha ativa) p/ disparo de e-mail —
 * re-sync idempotente não re-dispara (upsert de linha já ativa não é "nova").
 */
async function syncAtribuicoes(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  tarefaId: string,
  tenantId: string,
  criadoPor: string,
  values: TarefaFormValues
): Promise<{ erro: string | null; novas: { uid: string; papel: "responsavel" | "apoio" }[] }> {
  const linhas = [
    ...values.responsaveis.map((uid) => ({ uid, papel: "responsavel" as const })),
    ...values.apoios.map((uid) => ({ uid, papel: "apoio" as const })),
  ];

  // Snapshop das atribuições ativas ANTES do sync (para calcular as novas).
  const { data: atuais } = await supabase
    .from("tarefa_atribuicao")
    .select("user_id")
    .eq("tarefa_id", tarefaId)
    .is("removido_em", null);
  const ativos = new Set((atuais ?? []).map((a) => a.user_id as string));
  const novas = linhas.filter((l) => !ativos.has(l.uid));

  for (const { uid, papel } of linhas) {
    // upsert na PK composta reativa atribuição removida (removido_em → null)
    const { error } = await supabase.from("tarefa_atribuicao").upsert(
      {
        tarefa_id: tarefaId,
        user_id: uid,
        tenant_id: tenantId,
        papel,
        atribuido_por: criadoPor,
        removido_em: null,
      },
      { onConflict: "tarefa_id,user_id" }
    );
    if (error) return { erro: translatePgError(error), novas: [] };
  }
  return { erro: null, novas };
}

/** Dispara e-mails de atribuição (rework 0043) — falha de e-mail não bloqueia a escrita. */
async function enviarEmailsAtribuicao(args: {
  tarefaId: string;
  tarefaTitulo: string;
  obraId: string;
  atribuidorId: string;
  novas: { uid: string; papel: "responsavel" | "apoio" }[];
}): Promise<void> {
  if (args.novas.length === 0) return;
  const supabase = await createServerClient();
  const { data: obra } = await supabase
    .from("obra")
    .select("nome")
    .eq("id", args.obraId)
    .maybeSingle();
  const ids = [args.atribuidorId, ...args.novas.map((n) => n.uid)];
  const { data: users } = await supabase
    .from("app_user")
    .select("id, nome, email")
    .in("id", ids);
  const byId = new Map(
    (users ?? []).map((u) => [u.id as string, { nome: (u.nome as string) ?? "", email: (u.email as string) ?? "" }])
  );
  const atribuidor = byId.get(args.atribuidorId);
  const titulo = args.tarefaTitulo || (obra?.nome ? `Tarefa — ${obra.nome as string}` : "Tarefa");
  for (const nova of args.novas) {
    const u = byId.get(nova.uid);
    if (!u?.email || nova.uid === args.atribuidorId) continue; // não auto-notificar
    try {
      await notificarAtribuicaoTarefa({
        email: u.email,
        nome: u.nome || u.email,
        atribuidorNome: atribuidor?.nome || NOME_PRODUTO,
        tarefaTitulo: titulo,
        tarefaId: args.tarefaId,
        papel: nova.papel,
      });
    } catch (err) {
      logger.warn({ err }, "[tarefa.enviarEmailsAtribuicao]");
    }
  }
}

/**
 * Move a tarefa no kanban (drag-and-drop) — valida transição na lib.
 * Sem `posicao` o trigger da 0087 põe o card no topo da coluna destino.
 */
export async function updateTarefaStatus(args: {
  tarefaId: string;
  de: string;
  para: string;
  posicao?: number;
}): Promise<TarefaWriteResult> {
  const { tarefaId, de, para, posicao } = args;
  const supabase = await createServerClient();

  const erroTransicao = validarTransicaoComDatas({
    de: de as never,
    para: para as never,
    dataConclusaoAtual: null,
  });
  if (erroTransicao) return { ok: false, error: erroTransicao };

  const hoje = hojeLocal();
  const efeito = efeitoDatasParaTransicao(para as never, hoje);
  const user = await requireUser();
  // Rework 0043: quem concluiu fica registrado (e é limpo ao sair de concluída).
  const patchConclusao =
    para === "concluida"
      ? { concluida_por: user.id }
      : { concluida_por: null };

  const { data, error } = await supabase
    .from("tarefa")
    .update({
      status: para,
      ...efeito,
      ...patchConclusao,
      ...(posicao === undefined ? {} : { posicao }),
    })
    .eq("id", tarefaId)
    // T-214 / T-202: `de` vem do navegador — o update só vale se a tarefa
    // ainda estiver nessa coluna (senão outra pessoa já a moveu).
    .eq("status", de)
    .is("excluido_em", null)
    .select("id")
    .maybeSingle();
  if (error) {
    return { ok: false, error: translatePgError(error) };
  }
  if (!data) {
    return {
      ok: false,
      error: "A tarefa mudou de coluna ou não está mais acessível. Recarregue o quadro.",
    };
  }
  return { ok: true, id: tarefaId };
}

/**
 * Reordena o card dentro da própria coluna (T-172). Só toca `posicao` — passar
 * por `updateTarefaStatus` recarimbaria data_conclusao/concluida_por.
 */
export async function reordenarTarefa(args: {
  tarefaId: string;
  posicao: number;
}): Promise<TarefaWriteResult> {
  const { tarefaId, posicao } = args;
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tarefa")
    .update({ posicao })
    .eq("id", tarefaId)
    .is("excluido_em", null)
    .select("id")
    .maybeSingle();
  if (error || !data) {
    return {
      ok: false,
      error: translatePgError(error, "Tarefa não encontrada ou sem permissão."),
    };
  }
  return { ok: true, id: tarefaId };
}

export interface TarefaPosicaoRow {
  id: string;
  obra_id: string;
  status: string;
  posicao: number;
}

/** Posições atuais (lidas pela RLS) do card e dos vizinhos de um movimento. */
export async function lerPosicoesTarefas(
  ids: string[]
): Promise<TarefaPosicaoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tarefa")
    .select("id, obra_id, status, posicao")
    .in("id", ids)
    .is("excluido_em", null);
  if (error) {
    logger.warn({ err: error }, "[tarefa.lerPosicoesTarefas]");
    return [];
  }
  return (data ?? []) as TarefaPosicaoRow[];
}

/** Reespaça a coluna quando o gap fracionário se esgota; falha não desfaz o movimento já gravado. */
export async function rebalancearColunaTarefa(
  obraId: string,
  status: string
): Promise<void> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("tarefa_rebalancear_coluna", {
    p_obra_id: obraId,
    p_status: status,
  });
  if (error) {
    logger.warn({ err: error }, "[tarefa.rebalancearColunaTarefa]");
  }
}

/** Edita título/descrição/prioridade/datas + substitui atribuições. */
export async function updateTarefa(
  tarefaId: string,
  values: TarefaFormValues & { status?: string }
): Promise<TarefaWriteResult> {
  const user = await requireUser();
  const supabase = await createServerClient();

  const { data: atual } = await supabase
    .from("tarefa")
    .select("id, status, tenant_id, concluida_por, obra_id, origem_tipo")
    .eq("id", tarefaId)
    .maybeSingle();
  if (!atual) {
    return { ok: false, error: "Tarefa não encontrada ou sem permissão." };
  }
  // Campo: NC só vai para quem vê relatórios (tarefa comum não tem essa regra).
  if (atual.origem_tipo === "nc") {
    const recusa = atribuicaoNcRecusada(await listMembrosObra(atual.obra_id as string), [
      ...values.responsaveis,
      ...values.apoios,
    ]);
    if (recusa) return { ok: false, error: recusa };
  }

  const patch: Record<string, unknown> = {
    titulo: values.titulo,
    descricao: values.descricao || null,
    prioridade: values.prioridade,
    data_inicio_planejada: values.data_inicio_planejada || null,
    data_fim_planejada: values.data_fim_planejada || null,
  };
  if (values.status) {
    patch.status = values.status;
    const hoje = hojeLocal();
    const efeito = efeitoDatasParaTransicao(values.status as never, hoje);
    patch.data_conclusao = values.status === "concluida" ? efeito.data_conclusao : null;
    // Rework 0043: preserva quem concluiu; registra quem está concluindo agora.
    patch.concluida_por =
      values.status === "concluida"
        ? ((atual.concluida_por as string | null) ?? user.id)
        : null;
  }

  const { error } = await supabase
    .from("tarefa")
    .update(patch)
    .eq("id", tarefaId);
  if (error) {
    return { ok: false, error: translatePgError(error) };
  }

  const sync = await syncAtribuicoes(
    supabase,
    tarefaId,
    atual.tenant_id as string,
    user.id,
    values
  );
  if (sync.erro) return { ok: false, error: sync.erro };
  if (sync.novas.length > 0) {
    const { data: tRow } = await supabase
      .from("tarefa")
      .select("titulo, obra_id")
      .eq("id", tarefaId)
      .maybeSingle();
    await enviarEmailsAtribuicao({
      tarefaId,
      tarefaTitulo: (tRow?.titulo as string) ?? values.titulo,
      obraId: (tRow?.obra_id as string) ?? "",
      atribuidorId: user.id,
      novas: sync.novas,
    });
  }

  return { ok: true, id: tarefaId };
}

/** Soft delete — REMOVE do kanban sem perder auditoria. */
export async function arquivarTarefa(tarefaId: string): Promise<TarefaWriteResult> {
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("tarefa")
    .update({ excluido_em: new Date().toISOString() })
    .eq("id", tarefaId);
  if (error) return { ok: false, error: translatePgError(error) };
  return { ok: true, id: tarefaId };
}

