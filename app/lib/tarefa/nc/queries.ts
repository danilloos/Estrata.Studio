import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { resolveTenantId } from "@/lib/tenant";
import type { TarefaFormValues } from "../schema";
import { notificarNcAberta } from "@/lib/notifications/templates";
import { createTarefa, listMembrosObra } from "../queries";
import { translatePgError, type TarefaWriteResult } from "../_shared";
import { aberturaDaOrigem, aberturaDescargaDaOrigem, montarOcorrencias, type OcorrenciasResultado } from "./ocorrencias";
import {
  isEtapaNc,
  PARAMETRO_NC_MEDIA_LOTE_LABEL,
  referenciaNcMediaLote,
  tituloNcMediaLote,
  type DisposicaoNc,
  type EtapaNc,
  type OrigemNc,
  type ParametroNcMediaLote,
} from "./status";

/**
 * NC automática — funil Control S3 (2026-08-24). Extraído do núcleo na fatia 2
 * do T-53.
 *
 * Não reemite número em replay: a idempotência de `createTarefa` (índice único
 * por origem, migration 0024) já garante 1 NC por ocorrência.
 */

// ----------------------------------------------------------------------------
// NC automática (funil Control S3, 2026-08-24)
// ----------------------------------------------------------------------------

/**
 * Abre (ou reusa, se a ficha for reprovada de novo) a NC de uma ficha
 * reprovada. Chamada por `lib/ficha/queries.ts:updateFichaStatus` — NUNCA
 * pelo form manual de tarefa, por isso monta `TarefaFormValues` direto em
 * código em vez de passar por `TAREFA_FORM_SCHEMA` (que exige ≥1
 * responsável — a NC nasce sem responsável, é o gestor quem atribui ao
 * tratar o e-mail).
 *
 * `numero` (NC-AAAA-0001, sequencial por obra/ano) vem do banco
 * (`atribuir_numero_nc`, migration 0114, T-214 B-03): trava a sequência,
 * calcula max + 1 e grava na mesma transação; se a tarefa já tem número
 * (ficha reprovada de novo), devolve o mesmo. A idempotência de
 * `createTarefa` já garante 1 NC por ficha via o índice único
 * (tenant, obra, origem_tipo, origem_id).
 */
export async function criarNcAutomatica(args: {
  obraId: string;
  fichaId: string;
  titulo: string;
  descricao: string;
  criadoPor: string;
}): Promise<
  | { ok: true; id: string; numero: string | null; reaproveitada?: boolean; ignorada?: boolean }
  | { ok: false; error: string }
> {
  const { obraId, fichaId, titulo, descricao, criadoPor } = args;
  const supabase = await createServerClient();
  const tenantId = await resolveTenantId(supabase, criadoPor);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar o tenant para abrir a NC." };
  }

  const values: TarefaFormValues = {
    titulo,
    descricao,
    prioridade: "alta",
    data_inicio_planejada: "",
    data_fim_planejada: "",
    responsaveis: [],
    apoios: [],
  };

  const criada = await createTarefa({
    obraId,
    values,
    origem: { tipo: "nc", id: fichaId, href: `/fichas/${fichaId}` },
    criadoPor,
  });
  if (!criada.ok) return criada;

  // Cancelada com as mesmas medidas: a ficha foi reprovada de novo sem mudar nada, nada nasce.
  if (criada.ignorada) {
    return { ok: true, id: criada.id, numero: criada.anterior?.numero ?? null, ignorada: true };
  }

  const { data: numero, error: numErr } = await supabase.rpc("atribuir_numero_nc", {
    p_tarefa: criada.id,
  });
  if (numErr) {
    logger.warn({ err: numErr, tarefaId: criada.id }, "[tarefa.criarNcAutomatica] numero");
  }
  const numeroGravado = numErr ? null : ((numero as string | null) ?? null);

  // NC que já estava aberta: o gestor já foi avisado quando ela nasceu.
  if (criada.reaproveitada) {
    return { ok: true, id: criada.id, numero: numeroGravado, reaproveitada: true };
  }

  // O e-mail só leva número que o banco gravou (B-03: antes ia um número
  // calculado que podia não ter sido salvo).
  await notificarGestoresNc({
    obraId,
    tarefaId: criada.id,
    numero: numeroGravado ?? "sem número",
    titulo,
    descricao,
    anterior: criada.anterior?.numero
      ? { numero: criada.anterior.numero, situacao: criada.anterior.etapa }
      : undefined,
  });

  return { ok: true, id: criada.id, numero: numeroGravado };
}

/** Notifica todos os gestores da obra — sem gestor cadastrado, só loga. */
async function notificarGestoresNc(args: {
  obraId: string;
  tarefaId: string;
  numero: string;
  titulo: string;
  descricao: string;
  anterior?: { numero: string; situacao: "encerrada" | "cancelada" };
}): Promise<void> {
  const membros = await listMembrosObra(args.obraId);
  const gestores = membros.filter((m) => m.role === "gestor" && m.email);
  if (gestores.length === 0) {
    logger.warn({ obraId: args.obraId }, "[tarefa.notificarGestoresNc] sem gestor cadastrado na obra");
    return;
  }
  for (const g of gestores) {
    void notificarNcAberta({
      email: g.email,
      nome: g.nome,
      numero: args.numero,
      titulo: args.titulo,
      descricao: args.descricao,
      tarefaId: args.tarefaId,
      ...(args.anterior ? { anterior: args.anterior } : {}),
    });
  }
}

/**
 * NC automática da CARGA RETIDA (T-250 4a-b, DECISÃO-80): a NC nasce no banco
 * (`registrar_saida`, migration 0138); aqui só sai o aviso, pelo mesmo template da NC
 * da ficha (`notificarNcAberta`), aos gestores da obra de destino e aos administradores
 * do cliente. Leitura dos destinatários pela conexão do dono: o fiscal da usina que
 * registrou pode não ser membro da obra de destino (a RLS esconderia os gestores).
 * Falha na leitura ou no envio só loga — a saída já está gravada.
 */
export async function notificarNcCargaRetida(args: { ncId: string; numero: string | null }): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: nc } = await admin
      .from("tarefa")
      .select("id, tenant_id, obra_id, titulo, descricao")
      .eq("id", args.ncId)
      .eq("origem_tipo", "nc")
      .maybeSingle();
    if (!nc) {
      logger.warn({ ncId: args.ncId }, "[tarefa.notificarNcCargaRetida] NC não encontrada");
      return;
    }
    const n = nc as { tenant_id: string; obra_id: string; titulo: string; descricao: string | null };
    const { data: obra } = await admin.from("obra").select("projeto_id").eq("id", n.obra_id).maybeSingle();
    const { data: membros } = await admin
      .from("projeto_membership")
      .select("user_id, role")
      .eq("projeto_id", (obra as { projeto_id?: string } | null)?.projeto_id ?? "")
      .eq("role", "gestor");
    const gestores = ((membros ?? []) as { user_id: string }[]).map((m) => m.user_id);
    const { data: usuarios } = await admin.from("app_user").select("id, nome, email, is_tenant_admin").eq("tenant_id", n.tenant_id);
    const destinatarios = ((usuarios ?? []) as { id: string; nome: string; email: string; is_tenant_admin: boolean }[])
      .filter((u) => u.email && (u.is_tenant_admin || gestores.includes(u.id)));
    if (destinatarios.length === 0) {
      logger.warn({ obraId: n.obra_id }, "[tarefa.notificarNcCargaRetida] sem gestor nem admin para avisar");
      return;
    }
    for (const u of destinatarios) {
      notificarNcAberta({
        email: u.email,
        nome: u.nome,
        numero: args.numero ?? "sem número",
        titulo: n.titulo,
        descricao: n.descricao ?? "",
        tarefaId: args.ncId,
      }).catch((err: unknown) => logger.warn({ err, ncId: args.ncId }, "[tarefa.notificarNcCargaRetida] envio"));
    }
  } catch (err) {
    logger.warn({ err, ncId: args.ncId }, "[tarefa.notificarNcCargaRetida]");
  }
}

// ----------------------------------------------------------------------------
// Quadro de NC (T-218 f1)
// ----------------------------------------------------------------------------

/** Card do quadro /nc: `tarefa` + `tarefa_nc` + nome da obra. */
export interface NcCard {
  id: string;
  obra_id: string;
  obra_nome: string;
  numero: string | null;
  titulo: string;
  descricao: string | null;
  prioridade: string;
  etapa_nc: EtapaNc;
  prazo: string | null;
  posicao: number;
  criado_em: string;
  criado_por: string | null;
  origem_href: string | null;
  origem_nc: OrigemNc;
  referencia: string | null;
  disposicao: DisposicaoNc | null;
  disposicao_justificativa: string | null;
  causa_raiz: string | null;
  acao_corretiva: string | null;
  evidencia_eficacia: string | null;
  motivo_cancelamento: string | null;
  migrada: boolean;
  responsaveis: { user_id: string; nome: string }[];
  /** Quem cancelou e quando. Vazio nas canceladas de antes do registro. Só `listNcs` preenche os nomes. */
  cancelado_por?: string | null;
  cancelado_por_nome?: string | null;
  cancelado_em?: string | null;
  /** Quem encerrou e quando. Só `listNcs` preenche o nome. */
  encerrado_por?: string | null;
  encerrado_por_nome?: string | null;
  encerrado_em?: string | null;
  /** NC da mesma ficha que terminou antes desta, e a que nasceu depois. Só `listNcs` preenche, só as que o usuário enxerga. */
  anterior?: NcVinculo | null;
  proxima?: NcVinculo | null;
  nc_anterior_id?: string | null;
}

export interface NcVinculo {
  id: string;
  numero: string | null;
  etapa: EtapaNc;
}

// `tarefa_nc!tarefa_nc_tarefa_id_fkey`: a ligação com a NC anterior (0229) criou uma segunda
// relação entre as duas tabelas; sem a dica o PostgREST recusa o embed por ambiguidade.
const NC_SELECT =
  "id, obra_id, numero, titulo, descricao, prioridade, etapa_nc, data_fim_planejada, posicao, criado_em, criado_por, origem_href, " +
  "obra(nome), tarefa_nc:tarefa_nc!tarefa_nc_tarefa_id_fkey(origem_nc, referencia, disposicao, disposicao_justificativa, causa_raiz, acao_corretiva, evidencia_eficacia, motivo_cancelamento, migrada, " +
  "nc_anterior_id, cancelado_por, cancelado_em, verificado_por, verificado_em)";

type NcLinhaBruta = Record<string, unknown> & {
  obra: { nome: string } | { nome: string }[] | null;
  tarefa_nc: Record<string, unknown> | Record<string, unknown>[] | null;
};

function um<T>(v: T | T[] | null): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

function paraNcCard(
  l: NcLinhaBruta,
  resp: Map<string, { user_id: string; nome: string }[]>
): NcCard | null {
  const nc = um(l.tarefa_nc);
  const etapa = l.etapa_nc;
  if (!nc || !isEtapaNc(etapa)) return null;
  const id = l.id as string;
  return {
    id,
    obra_id: l.obra_id as string,
    obra_nome: um(l.obra)?.nome ?? "",
    numero: (l.numero as string | null) ?? null,
    titulo: l.titulo as string,
    descricao: (l.descricao as string | null) ?? null,
    prioridade: l.prioridade as string,
    etapa_nc: etapa,
    prazo: (l.data_fim_planejada as string | null) ?? null,
    posicao: Number(l.posicao ?? 0),
    criado_em: l.criado_em as string,
    criado_por: (l.criado_por as string | null) ?? null,
    origem_href: (l.origem_href as string | null) ?? null,
    origem_nc: nc.origem_nc as OrigemNc,
    referencia: (nc.referencia as string | null) ?? null,
    disposicao: (nc.disposicao as DisposicaoNc | null) ?? null,
    disposicao_justificativa: (nc.disposicao_justificativa as string | null) ?? null,
    causa_raiz: (nc.causa_raiz as string | null) ?? null,
    acao_corretiva: (nc.acao_corretiva as string | null) ?? null,
    evidencia_eficacia: (nc.evidencia_eficacia as string | null) ?? null,
    motivo_cancelamento: (nc.motivo_cancelamento as string | null) ?? null,
    migrada: Boolean(nc.migrada),
    responsaveis: resp.get(id) ?? [],
    nc_anterior_id: (nc.nc_anterior_id as string | null) ?? null,
    cancelado_por: (nc.cancelado_por as string | null) ?? null,
    cancelado_em: (nc.cancelado_em as string | null) ?? null,
    encerrado_por: etapa === "encerrada" ? ((nc.verificado_por as string | null) ?? null) : null,
    encerrado_em: etapa === "encerrada" ? ((nc.verificado_em as string | null) ?? null) : null,
  };
}

/**
 * Nomes de quem cancelou ou encerrou e as NC ligadas (anterior e seguinte), para o painel.
 * Só o que a RLS deixa ver: NC ou usuário que o chamador não enxerga fica de fora.
 */
async function completarNcs(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  cards: NcCard[]
): Promise<NcCard[]> {
  if (cards.length === 0) return cards;
  const uids = [...new Set(cards.flatMap((c) => [c.cancelado_por, c.encerrado_por]).filter((u): u is string => !!u))];
  const nomes = new Map<string, string>();
  if (uids.length > 0) {
    const { data } = await supabase.from("app_user").select("id, nome").in("id", uids);
    for (const u of data ?? []) nomes.set(u.id as string, (u.nome as string) ?? "");
  }
  // Seguinte de cada NC = a que aponta para ela. Cada NC tem no máximo uma (a trava única por origem).
  const { data: segs } = await supabase
    .from("tarefa_nc")
    .select("tarefa_id, nc_anterior_id")
    .in("nc_anterior_id", cards.map((c) => c.id));
  const seguinteDe = new Map<string, string>();
  for (const s of segs ?? []) seguinteDe.set(s.nc_anterior_id as string, s.tarefa_id as string);
  const ids = [
    ...new Set([...cards.map((c) => c.nc_anterior_id), ...seguinteDe.values()].filter((i): i is string => !!i)),
  ];
  const porId = new Map<string, NcVinculo>();
  if (ids.length > 0) {
    const { data } = await supabase
      .from("tarefa")
      .select("id, numero, etapa_nc")
      .in("id", ids)
      .is("excluido_em", null);
    for (const t of data ?? []) {
      if (isEtapaNc(t.etapa_nc)) porId.set(t.id as string, { id: t.id as string, numero: (t.numero as string | null) ?? null, etapa: t.etapa_nc });
    }
  }
  return cards.map((c) => ({
    ...c,
    cancelado_por_nome: c.cancelado_por ? (nomes.get(c.cancelado_por) ?? null) : null,
    encerrado_por_nome: c.encerrado_por ? (nomes.get(c.encerrado_por) ?? null) : null,
    anterior: c.nc_anterior_id ? (porId.get(c.nc_anterior_id) ?? null) : null,
    proxima: seguinteDe.has(c.id) ? (porId.get(seguinteDe.get(c.id) as string) ?? null) : null,
  }));
}

async function responsaveisPorTarefa(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  ids: string[]
): Promise<Map<string, { user_id: string; nome: string }[]>> {
  const mapa = new Map<string, { user_id: string; nome: string }[]>();
  if (ids.length === 0) return mapa;
  const { data: atrib, error } = await supabase
    .from("tarefa_atribuicao")
    .select("tarefa_id, user_id")
    .in("tarefa_id", ids)
    .eq("papel", "responsavel")
    .is("removido_em", null);
  if (error) {
    logger.warn({ err: error }, "[nc.responsaveisPorTarefa]");
    return mapa;
  }
  const userIds = [...new Set((atrib ?? []).map((a) => a.user_id as string))];
  const nomes = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: users } = await supabase.from("app_user").select("id, nome").in("id", userIds);
    for (const u of users ?? []) nomes.set(u.id as string, (u.nome as string) ?? "");
  }
  for (const a of atrib ?? []) {
    const tid = a.tarefa_id as string;
    const lista = mapa.get(tid) ?? [];
    lista.push({ user_id: a.user_id as string, nome: nomes.get(a.user_id as string) ?? "(user removido)" });
    mapa.set(tid, lista);
  }
  return mapa;
}

/**
 * NCs do quadro. `obraId` null = todas as obras que o caller enxerga (D28).
 * Canceladas só vêm com `incluirCanceladas` (D27). A RLS decide a visibilidade (D29).
 */
export async function listNcs(args: {
  obraId: string | null;
  incluirCanceladas: boolean;
}): Promise<NcCard[]> {
  const supabase = await createServerClient();
  let q = supabase.from("tarefa").select(NC_SELECT).eq("origem_tipo", "nc").is("excluido_em", null);
  if (args.obraId) q = q.eq("obra_id", args.obraId);
  if (!args.incluirCanceladas) q = q.neq("etapa_nc", "cancelada");
  const { data, error } = await q
    .order("posicao", { ascending: true })
    .order("criado_em", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[nc.listNcs]");
    return [];
  }
  const linhas = (data ?? []) as unknown as NcLinhaBruta[];
  const resp = await responsaveisPorTarefa(supabase, linhas.map((l) => l.id as string));
  const cards = linhas.map((l) => paraNcCard(l, resp)).filter((c): c is NcCard => c !== null);
  return completarNcs(supabase, cards);
}

/** Quantas NC canceladas o usuário enxerga (para o contador sempre visível do quadro). */
export async function contarNcsCanceladas(args: { obraId: string | null }): Promise<number> {
  const supabase = await createServerClient();
  let q = supabase
    .from("tarefa")
    .select("id", { count: "exact", head: true })
    .eq("origem_tipo", "nc")
    .eq("etapa_nc", "cancelada")
    .is("excluido_em", null);
  if (args.obraId) q = q.eq("obra_id", args.obraId);
  const { count, error } = await q;
  if (error) {
    logger.warn({ err: error }, "[nc.contarNcsCanceladas]");
    return 0;
  }
  return count ?? 0;
}

export async function getNc(tarefaId: string): Promise<NcCard | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tarefa")
    .select(NC_SELECT)
    .eq("id", tarefaId)
    .eq("origem_tipo", "nc")
    .is("excluido_em", null)
    .maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[nc.getNc]");
    return null;
  }
  const linha = data as unknown as NcLinhaBruta;
  const resp = await responsaveisPorTarefa(supabase, [linha.id as string]);
  return paraNcCard(linha, resp);
}

/**
 * Ocorrências da NC (T-250 4b-b, DECISÃO-82): comentários (`tarefa_comentario`, RLS da 0043) e as
 * cargas ligadas (`saida_carga.nc_localizacao_id`, RLS da saída). Quem não vê a saída recebe o
 * link do ticket público. O chamador confere a NC com `getNc` antes. Erro em qualquer leitura = erro
 * (4b-c): nada de lista vazia nem abertura deduzida.
 */
export async function listOcorrenciasNc(ncId: string): Promise<OcorrenciasResultado> {
  const supabase = await createServerClient();
  const [nc, com, sai, des] = await Promise.all([
    supabase.from("tarefa").select("origem_id").eq("id", ncId).maybeSingle(),
    supabase.from("tarefa_comentario").select("id, conteudo, criado_em").eq("tarefa_id", ncId).order("criado_em", { ascending: true }),
    supabase.from("saida_carga").select("id, codigo, data_hora").eq("nc_localizacao_id", ncId).order("data_hora", { ascending: true }),
    // T-250 6b: descargas ligadas à NC (localização da descarga ou recusa na pista), sob a RLS da descarga.
    supabase.from("descarga_carga").select("id, codigo, data_hora").or(`nc_localizacao_id.eq.${ncId},nc_id.eq.${ncId}`).order("data_hora", { ascending: true }),
  ]);
  const erro = nc.error ?? com.error ?? sai.error ?? des.error;
  if (erro) {
    logger.warn({ err: erro, ncId }, "[nc.listOcorrenciasNc]");
    return { ok: false };
  }
  const origemId = (nc.data as { origem_id?: string | null } | null)?.origem_id ?? null;
  type Registro = { id: string; codigo: string; data_hora: string };
  return {
    ok: true,
    itens: montarOcorrencias(
      (com.data ?? []) as { id: string; conteudo: string; criado_em: string }[],
      (sai.data ?? []) as Registro[],
      aberturaDaOrigem(origemId),
      (des.data ?? []) as Registro[],
      aberturaDescargaDaOrigem(origemId)
    ),
  };
}

export type NcCamposPatch = Partial<
  Pick<
    NcCard,
    | "disposicao"
    | "disposicao_justificativa"
    | "causa_raiz"
    | "acao_corretiva"
    | "evidencia_eficacia"
    | "motivo_cancelamento"
    | "origem_nc"
    | "referencia"
  >
>;

/** Grava campos da NC (`tarefa_nc`); a RLS e o trigger decidem quem pode (D30). */
export async function salvarCamposNc(tarefaId: string, patch: NcCamposPatch): Promise<TarefaWriteResult> {
  if (Object.keys(patch).length === 0) return { ok: true, id: tarefaId };
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tarefa_nc")
    .update(patch)
    .eq("tarefa_id", tarefaId)
    .select("tarefa_id")
    .maybeSingle();
  if (error) return { ok: false, error: translatePgError(error, "Falha ao salvar a NC.") };
  if (!data) return { ok: false, error: "NC não encontrada ou sem permissão para editar." };
  return { ok: true, id: tarefaId };
}

/**
 * Muda a etapa. `de` vem do navegador: o update só vale se a NC ainda estiver
 * nela (outra pessoa pode ter movido). Status, datas e `verificado_*` são
 * derivados pelo trigger.
 */
export async function moverEtapaNc(args: {
  tarefaId: string;
  de: EtapaNc;
  para: EtapaNc;
  posicao?: number;
}): Promise<TarefaWriteResult> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tarefa")
    .update({ etapa_nc: args.para, ...(args.posicao === undefined ? {} : { posicao: args.posicao }) })
    .eq("id", args.tarefaId)
    .eq("etapa_nc", args.de)
    .is("excluido_em", null)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: translatePgError(error, "Falha ao mover a NC.") };
  if (!data) {
    return { ok: false, error: "A NC mudou de etapa ou não está mais acessível. Recarregue o quadro." };
  }
  return { ok: true, id: args.tarefaId };
}

/**
 * NC da média do lote (T-227 S4.4, DECISÃO-65): aberta pelo gestor no detalhe do
 * lote, ligada ao lote (`origem_href` `/lotes/<id>`) e ao parâmetro (`referencia`).
 * Sem e-mail. Idempotente por consulta: enquanto houver NC não encerrada nem
 * cancelada do mesmo lote e parâmetro, devolve a existente (sem migration: sem
 * `origem_id`, o índice único por origem não se aplica).
 */
export async function abrirNcMediaLote(args: {
  obraId: string;
  criadoPor: string;
  loteId: string;
  ticket: string;
  parametro: ParametroNcMediaLote;
  detalhe: string;
}): Promise<{ ok: true; id: string; jaExistia: boolean } | { ok: false; error: string }> {
  const href = `/lotes/${args.loteId}`;
  const referencia = referenciaNcMediaLote(args.ticket, args.parametro);
  const supabase = await createServerClient();

  const { data: abertas, error: leituraErr } = await supabase
    .from("tarefa")
    .select("id, titulo, tarefa_nc:tarefa_nc!tarefa_nc_tarefa_id_fkey(referencia)")
    .eq("obra_id", args.obraId)
    .eq("origem_tipo", "nc")
    .eq("origem_href", href)
    .is("excluido_em", null)
    .not("etapa_nc", "in", "(encerrada,cancelada)");
  if (leituraErr) {
    logger.warn({ err: leituraErr }, "[nc.abrirNcMediaLote] leitura");
    return { ok: false, error: "Não foi possível conferir as NCs do lote. Tente novamente." };
  }
  const titulo = tituloNcMediaLote(args.ticket, args.parametro);
  // Acha pela referência OU pelo título: se salvarCamposNc falhar depois de criar a tarefa, a NC fica sem
  // referência, mas o título (gravado junto) evita a duplicata no clique seguinte.
  // ponytail: o título é editável; se o gestor renomear uma NC que perdeu a referência, um novo clique pode duplicar.
  const existente = ((abertas ?? []) as unknown as Array<{ id: string; titulo: string; tarefa_nc: unknown }>).find((t) => {
    const nc = um(t.tarefa_nc as Record<string, unknown> | Record<string, unknown>[] | null);
    return nc?.referencia === referencia || t.titulo === titulo;
  });
  if (existente) {
    // Achada só pelo título (referência não gravada na 1ª vez): repara agora; se falhar, é erro, não "já existe".
    const nc = um(existente.tarefa_nc as Record<string, unknown> | Record<string, unknown>[] | null);
    if (nc?.referencia !== referencia) {
      const reparo = await salvarCamposNc(existente.id, { origem_nc: "ensaio", referencia });
      if (!reparo.ok) return reparo;
    }
    return { ok: true, id: existente.id, jaExistia: true };
  }

  const rotulo = PARAMETRO_NC_MEDIA_LOTE_LABEL[args.parametro];
  // ponytail: checar-e-inserir sem lock; dois gestores no mesmo segundo podem abrir 2 NCs — cancelar uma no /nc; lock/índice se acontecer
  const criada = await createTarefa({
    obraId: args.obraId,
    values: {
      titulo,
      descricao: `Média de ${rotulo} do lote ${args.ticket} reprovada. ${args.detalhe}`.slice(0, 2000),
      prioridade: "alta",
      data_inicio_planejada: "",
      data_fim_planejada: "",
      responsaveis: [],
      apoios: [],
    },
    origem: { tipo: "nc", href },
    criadoPor: args.criadoPor,
  });
  if (!criada.ok) return criada;

  const { error: numErr } = await supabase.rpc("atribuir_numero_nc", { p_tarefa: criada.id });
  if (numErr) logger.warn({ err: numErr, tarefaId: criada.id }, "[nc.abrirNcMediaLote] numero");

  const dados = await salvarCamposNc(criada.id, { origem_nc: "ensaio", referencia });
  if (!dados.ok) return dados;
  return { ok: true, id: criada.id, jaExistia: false };
}

/** NC aberta à mão (D24/D25): `tarefa` com origem nc sem origem_id + origem/referência. */
export async function abrirNcManual(args: {
  obraId: string;
  criadoPor: string;
  titulo: string;
  descricao: string;
  prioridade: TarefaFormValues["prioridade"];
  prazo: string;
  origem_nc: OrigemNc;
  referencia: string;
}): Promise<TarefaWriteResult> {
  const criada = await createTarefa({
    obraId: args.obraId,
    values: {
      titulo: args.titulo,
      descricao: args.descricao,
      prioridade: args.prioridade,
      data_inicio_planejada: "",
      data_fim_planejada: args.prazo,
      responsaveis: [],
      apoios: [],
    },
    origem: { tipo: "nc" },
    criadoPor: args.criadoPor,
  });
  if (!criada.ok) return criada;

  const supabase = await createServerClient();
  const { error: numErr } = await supabase.rpc("atribuir_numero_nc", { p_tarefa: criada.id });
  if (numErr) logger.warn({ err: numErr, tarefaId: criada.id }, "[nc.abrirNcManual] numero");

  const dados = await salvarCamposNc(criada.id, {
    origem_nc: args.origem_nc,
    referencia: args.referencia.trim() === "" ? null : args.referencia.trim(),
  });
  if (!dados.ok) return dados;
  return { ok: true, id: criada.id };
}
