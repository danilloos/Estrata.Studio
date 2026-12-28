import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { resolveTenantId } from "@/lib/tenant";
import { conformidadeDoCalculo } from "@/lib/ficha/conformidade";
import type { RepeticaoNc } from "@/lib/ficha/repeticao";
import type { TarefaFormValues } from "../schema";
import {
  notificarContestacaoNc,
  notificarDecisaoCancelamentoNc,
  notificarNcAberta,
  notificarPedidoCancelamentoNc,
  notificarResponsavelNc,
  notificarRespostaContestacaoNc,
} from "@/lib/notifications/templates";
import { createTarefa, listMembrosObra } from "../queries";
import { translatePgError, type TarefaWriteResult } from "../_shared";
import { atribuicaoNcRecusada } from "./atribuicao";
import { mensagemErroCancelamentoNc, type PedidoCancelamentoNc } from "./cancelamento";
import {
  mensagemErroContestacaoNc,
  ncTerminada,
  type ContestacaoNc,
  type EventoNc,
  type LinhaDoTempoResultado,
} from "./contestacao";
import {
  aberturaDaOrigem,
  aberturaDescargaDaOrigem,
  montarOcorrencias,
  PREFIXO_OCORRENCIA_LOCALIZACAO,
  type OcorrenciasResultado,
} from "./ocorrencias";
import {
  isEtapaNc,
  ncVeioDeFicha,
  PARAMETRO_NC_MEDIA_LOTE_LABEL,
  referenciaNcMediaLote,
  tituloNcMediaLote,
  type DisposicaoNc,
  type EtapaNc,
  type OrigemNc,
  type CategoriaCancelamentoNc,
  type ParametroNcMediaLote,
  CATEGORIA_CANCELAMENTO_NC_LABEL,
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
    tenantId,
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

/**
 * Avisa quem trata a NC que nasceu: o responsável atribuído (0230: a NC de ficha já nasce com responsável) e os
 * gestores, administradores e donos da concessão da obra. Cada pessoa recebe uma vez. A lista final sai de uma
 * leitura pela conexão do dono, filtrada pelo cliente da NC e por conta ativa: ninguém de outro cliente recebe.
 * Sem destinatário ou com falha na leitura, só registra no log (a NC já está gravada).
 */
async function notificarGestoresNc(args: {
  tenantId: string;
  obraId: string;
  tarefaId: string;
  numero: string;
  titulo: string;
  descricao: string;
  anterior?: { numero: string; situacao: "encerrada" | "cancelada" };
}): Promise<void> {
  const membros = await listMembrosObra(args.obraId);
  const ids = new Set(membros.filter((m) => PAPEIS_AVISO_NC.includes(m.role)).map((m) => m.user_id));
  let destinatarios: { id: string; nome: string; email: string }[] = [];
  try {
    const admin = createAdminClient();
    const { data: atrib } = await admin
      .from("tarefa_atribuicao")
      .select("user_id")
      .eq("tarefa_id", args.tarefaId)
      .eq("papel", "responsavel")
      .is("removido_em", null);
    for (const a of (atrib ?? []) as { user_id: string }[]) ids.add(a.user_id);
    if (ids.size > 0) {
      const { data: usuarios, error } = await admin
        .from("app_user")
        .select("id, nome, email")
        .eq("tenant_id", args.tenantId)
        .is("cancelada_em", null)
        .in("id", [...ids]);
      if (error) throw error;
      destinatarios = ((usuarios ?? []) as { id: string; nome: string; email: string }[]).filter((u) => u.email);
    }
  } catch (err) {
    logger.warn({ err, obraId: args.obraId }, "[tarefa.notificarGestoresNc] leitura dos destinatários");
    return;
  }
  if (destinatarios.length === 0) {
    logger.warn({ obraId: args.obraId }, "[tarefa.notificarGestoresNc] sem gestor nem responsável para avisar");
    return;
  }
  const vistos = new Set<string>();
  for (const d of destinatarios) {
    const chave = d.email.trim().toLowerCase();
    if (vistos.has(d.id) || vistos.has(chave)) continue;
    vistos.add(d.id);
    vistos.add(chave);
    void notificarNcAberta({
      email: d.email,
      nome: d.nome,
      numero: args.numero,
      titulo: args.titulo,
      descricao: args.descricao,
      tarefaId: args.tarefaId,
      ...(args.anterior ? { anterior: args.anterior } : {}),
    });
  }
}

/** Papéis da concessão que recebem o aviso de NC aberta (além do responsável atribuído). */
const PAPEIS_AVISO_NC = ["gestor", "admin", "owner"];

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

/** Quantas NC canceladas o usuário enxerga (contador sempre visível do quadro); com `desde`, só as canceladas a partir dele. */
export async function contarNcsCanceladas(args: { obraId: string | null; desde?: string }): Promise<number> {
  const supabase = await createServerClient();
  let q = supabase
    .from("tarefa")
    .select(args.desde ? "id, nc:tarefa_nc!tarefa_nc_tarefa_id_fkey!inner(tarefa_id)" : "id", { count: "exact", head: true })
    .eq("origem_tipo", "nc")
    .eq("etapa_nc", "cancelada")
    .is("excluido_em", null);
  if (args.obraId) q = q.eq("obra_id", args.obraId);
  if (args.desde) q = q.gte("nc.cancelado_em", args.desde);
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
> & {
  /** 0230: motivo escrito para voltar a NC de etapa. Gravado antes do movimento; o banco o exige e guarda no histórico. */
  motivo_retorno?: string | null;
};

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

// ----------------------------------------------------------------------------
// Pedido de cancelamento com segunda pessoa (0230)
// ----------------------------------------------------------------------------

export type ResultadoCancelamentoNc = { ok: true } | { ok: false; error: string };

/**
 * Quem pode conferir um cancelamento nesta obra: gestores do projeto da obra (gestor, admin, owner) e
 * administradores do cliente. Leitura pela conexão do dono, como `notificarNcCargaRetida`: a RLS do chamador
 * esconderia colegas. Só serve para avisar por e-mail; quem decide de verdade é o banco.
 */
async function pessoasDaNc(tarefaId: string): Promise<{
  tarefa: { id: string; tenant_id: string; obra_id: string; numero: string | null; titulo: string };
  usuarios: { id: string; nome: string; email: string; is_tenant_admin: boolean }[];
  gestores: Set<string>;
} | null> {
  const admin = createAdminClient();
  const { data: t } = await admin.from("tarefa").select("id, tenant_id, obra_id, numero, titulo").eq("id", tarefaId).maybeSingle();
  if (!t) return null;
  const tarefa = t as { id: string; tenant_id: string; obra_id: string; numero: string | null; titulo: string };
  const { data: obra } = await admin.from("obra").select("projeto_id").eq("id", tarefa.obra_id).maybeSingle();
  const { data: membros } = await admin
    .from("projeto_membership")
    .select("user_id, role")
    .eq("projeto_id", (obra as { projeto_id?: string } | null)?.projeto_id ?? "")
    .in("role", ["gestor", "admin", "owner"]);
  const { data: usuarios } = await admin.from("app_user").select("id, nome, email, is_tenant_admin").eq("tenant_id", tarefa.tenant_id);
  return {
    tarefa,
    usuarios: (usuarios ?? []) as { id: string; nome: string; email: string; is_tenant_admin: boolean }[],
    gestores: new Set(((membros ?? []) as { user_id: string }[]).map((m) => m.user_id)),
  };
}

/** Pede o cancelamento (`nc_cancelamento_pedir`). A NC não muda de etapa: espera outra pessoa conferir. */
export async function pedirCancelamentoNc(args: {
  tarefaId: string;
  categoria: CategoriaCancelamentoNc | string;
  motivo: string;
  evidencia: string;
  duplicadaId: string;
  solicitanteId: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("nc_cancelamento_pedir", {
    p_tarefa: args.tarefaId,
    p_categoria: args.categoria,
    p_motivo: args.motivo,
    p_evidencia: args.evidencia,
    p_duplicada: args.duplicadaId.trim() === "" ? null : args.duplicadaId,
  });
  if (error) return { ok: false, error: mensagemErroCancelamentoNc(error, "Falha ao pedir o cancelamento da NC.", "pedir") };

  // O pedido já está gravado: aviso que falha só loga.
  try {
    const p = await pessoasDaNc(args.tarefaId);
    if (p) {
      const solicitante = p.usuarios.find((u) => u.id === args.solicitanteId)?.nome ?? "Um gestor";
      const categoria =
        CATEGORIA_CANCELAMENTO_NC_LABEL[args.categoria as CategoriaCancelamentoNc] ?? String(args.categoria);
      for (const u of p.usuarios) {
        if (!u.email || u.id === args.solicitanteId || !(u.is_tenant_admin || p.gestores.has(u.id))) continue;
        Promise.resolve(
          notificarPedidoCancelamentoNc({
            email: u.email,
            nome: u.nome,
            numero: p.tarefa.numero ?? "sem número",
            titulo: p.tarefa.titulo,
            categoria,
            solicitante,
            tarefaId: args.tarefaId,
          })
        ).catch((err: unknown) => logger.warn({ err, tarefaId: args.tarefaId }, "[nc.pedirCancelamentoNc] envio"));
      }
    }
  } catch (err) {
    logger.warn({ err, tarefaId: args.tarefaId }, "[nc.pedirCancelamentoNc] avisos");
  }
  return { ok: true, id: data as string };
}

/** Confirma (cancela a NC) ou recusa (a NC segue aberta). Quem pediu não decide: o banco recusa (42501). */
export async function decidirCancelamentoNc(args: {
  pedidoId: string;
  aceitar: boolean;
  nota?: string;
  decisorId: string;
}): Promise<{ ok: true; resultado: "aceito" | "recusado" } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const nota = args.nota?.trim() ? args.nota.trim() : null;
  const { data, error } = await supabase.rpc("nc_cancelamento_decidir", {
    p_pedido: args.pedidoId,
    p_aceitar: args.aceitar,
    p_nota: nota,
  });
  if (error) return { ok: false, error: mensagemErroCancelamentoNc(error, "Falha ao decidir o pedido de cancelamento.", "decidir") };
  const resultado = data === "aceito" ? "aceito" : "recusado";

  try {
    const admin = createAdminClient();
    const { data: ped } = await admin.from("nc_cancelamento_pedido").select("id, tarefa_id, solicitado_por").eq("id", args.pedidoId).maybeSingle();
    const pedido = ped as { tarefa_id: string; solicitado_por: string | null } | null;
    const p = pedido ? await pessoasDaNc(pedido.tarefa_id) : null;
    const quemPediu = p?.usuarios.find((u) => u.id === pedido?.solicitado_por);
    if (p && quemPediu?.email) {
      Promise.resolve(
        notificarDecisaoCancelamentoNc({
          email: quemPediu.email,
          nome: quemPediu.nome,
          numero: p.tarefa.numero ?? "sem número",
          titulo: p.tarefa.titulo,
          aceito: resultado === "aceito",
          decisor: p.usuarios.find((u) => u.id === args.decisorId)?.nome ?? "Outro gestor",
          nota: nota ?? undefined,
          tarefaId: p.tarefa.id,
        })
      ).catch((err: unknown) => logger.warn({ err, pedidoId: args.pedidoId }, "[nc.decidirCancelamentoNc] envio"));
    }
  } catch (err) {
    logger.warn({ err, pedidoId: args.pedidoId }, "[nc.decidirCancelamentoNc] avisos");
  }
  return { ok: true, resultado };
}

/** Quem pediu retira o próprio pedido (a função do banco só aceita o solicitante). */
export async function retirarCancelamentoNc(pedidoId: string): Promise<ResultadoCancelamentoNc> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("nc_cancelamento_retirar", { p_pedido: pedidoId });
  if (error) return { ok: false, error: mensagemErroCancelamentoNc(error, "Falha ao retirar o pedido.", "retirar") };
  return { ok: true };
}

/**
 * Quantas pessoas, além de quem pediu, poderiam conferir. `null` = não deu para saber (banco sem a função):
 * a tela não afirma que ninguém pode conferir.
 */
export async function contarOutrosDecisoresNc(tarefaId: string): Promise<number | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("nc_outros_decisores", { p_tarefa: tarefaId });
  if (error) {
    logger.warn({ err: error, tarefaId }, "[nc.contarOutrosDecisoresNc]");
    return null;
  }
  return typeof data === "number" ? data : null;
}

export interface PedidosDaNc {
  /** Pedido esperando conferência (no máximo um por NC). */
  pendente: PedidoCancelamentoNc | null;
  /** Último pedido recusado, para a tela dizer por quê. */
  ultimaRecusa: PedidoCancelamentoNc | null;
}

/**
 * Pedidos pendentes e o último recusado de cada NC. Sem embed (a tabela tem FKs compostas para `tarefa`) e
 * tolerante: erro de leitura, como banco ainda sem a tabela, devolve mapa vazio e o quadro segue funcionando.
 */
export async function listPedidosCancelamentoNc(tarefaIds: string[]): Promise<Map<string, PedidosDaNc>> {
  const mapa = new Map<string, PedidosDaNc>();
  if (tarefaIds.length === 0) return mapa;
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("nc_cancelamento_pedido")
    .select(
      "id, tarefa_id, categoria, motivo, evidencia, nc_duplicada_id, solicitado_por, solicitado_em, decisao, decidido_por, decidido_em, nota_decisao"
    )
    .in("tarefa_id", tarefaIds)
    .in("decisao", ["pendente", "recusado"])
    .order("solicitado_em", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[nc.listPedidosCancelamentoNc]");
    return mapa;
  }
  type Linha = {
    id: string; tarefa_id: string; categoria: CategoriaCancelamentoNc; motivo: string; evidencia: string;
    nc_duplicada_id: string | null; solicitado_por: string | null; solicitado_em: string;
    decisao: "pendente" | "recusado"; decidido_por: string | null; decidido_em: string | null; nota_decisao: string | null;
  };
  const linhas = ((data ?? []) as Linha[]).slice().sort((a, b) => (a.solicitado_em < b.solicitado_em ? 1 : -1));
  if (linhas.length === 0) return mapa;

  const uids = [...new Set(linhas.flatMap((l) => [l.solicitado_por, l.decidido_por]).filter((u): u is string => !!u))];
  const nomes = new Map<string, string>();
  if (uids.length > 0) {
    const { data: us } = await supabase.from("app_user").select("id, nome").in("id", uids);
    for (const u of us ?? []) nomes.set(u.id as string, (u.nome as string) ?? "");
  }
  const dupIds = [...new Set(linhas.map((l) => l.nc_duplicada_id).filter((i): i is string => !!i))];
  const numeros = new Map<string, string | null>();
  if (dupIds.length > 0) {
    const { data: ts } = await supabase.from("tarefa").select("id, numero").in("id", dupIds);
    for (const t of ts ?? []) numeros.set(t.id as string, (t.numero as string | null) ?? null);
  }

  for (const l of linhas) {
    const pedido: PedidoCancelamentoNc = {
      id: l.id,
      tarefa_id: l.tarefa_id,
      categoria: l.categoria,
      motivo: l.motivo,
      evidencia: l.evidencia,
      nc_duplicada_id: l.nc_duplicada_id,
      nc_duplicada_numero: l.nc_duplicada_id ? (numeros.get(l.nc_duplicada_id) ?? null) : null,
      solicitado_por: l.solicitado_por,
      solicitado_por_nome: l.solicitado_por ? (nomes.get(l.solicitado_por) ?? null) : null,
      solicitado_em: l.solicitado_em,
      decisao: l.decisao,
      decidido_por_nome: l.decidido_por ? (nomes.get(l.decidido_por) ?? null) : null,
      decidido_em: l.decidido_em,
      nota_decisao: l.nota_decisao,
    };
    const atual = mapa.get(l.tarefa_id) ?? { pendente: null, ultimaRecusa: null };
    if (l.decisao === "pendente" && !atual.pendente) atual.pendente = pedido;
    if (l.decisao === "recusado" && !atual.ultimaRecusa) atual.ultimaRecusa = pedido;
    mapa.set(l.tarefa_id, atual);
  }
  return mapa;
}

// ----------------------------------------------------------------------------
// Contestação, pedido de reabertura e linha do tempo (0242)
// ----------------------------------------------------------------------------

type LinhaContestacao = Omit<ContestacaoNc, "feito_por_nome" | "respondido_por_nome" | "nc_nova_numero"> & { respondido_por: string | null };
const CONTESTACAO_SELECT =
  "id, tarefa_id, etapa_no_pedido, texto, feito_por, feito_em, prazo, decisao, respondido_por, respondido_em, resposta, nc_nova_id";

/** Contestações de cada NC, da mais nova para a mais antiga. Tolerante: erro de leitura devolve mapa vazio. */
export async function listContestacoesNc(tarefaIds: string[]): Promise<Map<string, ContestacaoNc[]>> {
  const mapa = new Map<string, ContestacaoNc[]>();
  if (tarefaIds.length === 0) return mapa;
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("nc_contestacao")
    .select(CONTESTACAO_SELECT)
    .in("tarefa_id", tarefaIds)
    .order("feito_em", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[nc.listContestacoesNc]");
    return mapa;
  }
  const linhas = ((data ?? []) as LinhaContestacao[]).slice().sort((a, b) => (a.feito_em < b.feito_em ? 1 : -1));
  const uids = [...new Set(linhas.flatMap((l) => [l.feito_por, l.respondido_por]).filter((u): u is string => !!u))];
  const nomes = new Map<string, string>();
  if (uids.length > 0) {
    const { data: us } = await supabase.from("app_user").select("id, nome").in("id", uids);
    for (const u of us ?? []) nomes.set(u.id as string, (u.nome as string) ?? "");
  }
  const novas = [...new Set(linhas.map((l) => l.nc_nova_id).filter((i): i is string => !!i))];
  const numeros = new Map<string, string | null>();
  if (novas.length > 0) {
    const { data: ts } = await supabase.from("tarefa").select("id, numero").in("id", novas);
    for (const t of ts ?? []) numeros.set(t.id as string, (t.numero as string | null) ?? null);
  }
  for (const { respondido_por, ...l } of linhas) {
    const item: ContestacaoNc = {
      ...l,
      feito_por_nome: l.feito_por ? (nomes.get(l.feito_por) ?? null) : null,
      respondido_por_nome: respondido_por ? (nomes.get(respondido_por) ?? null) : null,
      nc_nova_numero: l.nc_nova_id ? (numeros.get(l.nc_nova_id) ?? null) : null,
    };
    mapa.set(l.tarefa_id, [...(mapa.get(l.tarefa_id) ?? []), item]);
  }
  return mapa;
}

/** A linha recém-gravada, pela conexão do dono: serve só para montar os avisos por e-mail. */
async function contestacaoGravada(id: string): Promise<LinhaContestacao | null> {
  const { data } = await createAdminClient().from("nc_contestacao").select(CONTESTACAO_SELECT).eq("id", id).maybeSingle();
  return (data as LinhaContestacao | null) ?? null;
}

/** Registra a contestação ou o pedido de reabertura (`nc_contestar`). A NC não muda de etapa. */
export async function contestarNc(args: { tarefaId: string; texto: string; autorId: string }): Promise<ResultadoCancelamentoNc> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("nc_contestar", { p_tarefa: args.tarefaId, p_texto: args.texto });
  if (error) return { ok: false, error: mensagemErroContestacaoNc(error, "Falha ao registrar a contestação.", "contestar") };

  // O pedido já está gravado: aviso que falha só loga.
  try {
    const [p, c] = await Promise.all([pessoasDaNc(args.tarefaId), contestacaoGravada(data as string)]);
    if (p && c) {
      const autor = p.usuarios.find((u) => u.id === args.autorId)?.nome ?? "Quem acompanha a obra";
      for (const u of p.usuarios) {
        if (!u.email || u.id === args.autorId || !(u.is_tenant_admin || p.gestores.has(u.id))) continue;
        Promise.resolve(
          notificarContestacaoNc({
            email: u.email,
            nome: u.nome,
            numero: p.tarefa.numero ?? "sem número",
            titulo: p.tarefa.titulo,
            autor,
            reabertura: ncTerminada(c.etapa_no_pedido),
            texto: c.texto,
            prazo: c.prazo,
            tarefaId: args.tarefaId,
          })
        ).catch((err: unknown) => logger.warn({ err, tarefaId: args.tarefaId }, "[nc.contestarNc] envio"));
      }
    }
  } catch (err) {
    logger.warn({ err, tarefaId: args.tarefaId }, "[nc.contestarNc] avisos");
  }
  return { ok: true };
}

/**
 * Responde (`nc_contestacao_responder`). Aceita em NC terminada: o banco abre a NC nova, ou aponta a que já trata o
 * caso. Quem contestou recebe a resposta; o responsável só é avisado da NC que nasceu agora.
 */
export async function responderContestacaoNc(args: {
  contestacaoId: string;
  aceitar: boolean;
  resposta: string;
  quemId: string;
}): Promise<ResultadoCancelamentoNc> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("nc_contestacao_responder", {
    p_id: args.contestacaoId,
    p_aceitar: args.aceitar,
    p_resposta: args.resposta,
  });
  if (error) return { ok: false, error: mensagemErroContestacaoNc(error, "Falha ao registrar a resposta.", "responder") };

  try {
    const c = await contestacaoGravada(args.contestacaoId);
    const p = c ? await pessoasDaNc(c.tarefa_id) : null;
    if (c && p) await avisarResposta(c, p, args.quemId);
  } catch (err) {
    logger.warn({ err, contestacaoId: args.contestacaoId }, "[nc.responderContestacaoNc] avisos");
  }
  return { ok: true };
}

async function avisarResposta(c: LinhaContestacao, p: NonNullable<Awaited<ReturnType<typeof pessoasDaNc>>>, quemId: string): Promise<void> {
  const falhou = (err: unknown) => logger.warn({ err, contestacaoId: c.id }, "[nc.responderContestacaoNc] envio");
  const quem = p.usuarios.find((u) => u.id === quemId)?.nome ?? "O gestor da obra";
  const admin = createAdminClient();
  const { data } = c.nc_nova_id
    ? await admin.from("tarefa").select("id, numero, titulo, criado_em").eq("id", c.nc_nova_id).maybeSingle()
    : { data: null };
  const nova = data as { id: string; numero: string | null; titulo: string; criado_em: string } | null;

  const autor = p.usuarios.find((u) => u.id === c.feito_por);
  if (autor?.email) {
    Promise.resolve(
      notificarRespostaContestacaoNc({
        email: autor.email,
        nome: autor.nome,
        numero: p.tarefa.numero ?? "sem número",
        titulo: p.tarefa.titulo,
        reabertura: ncTerminada(c.etapa_no_pedido),
        aceita: c.decisao === "aceita",
        quem,
        resposta: c.resposta ?? "",
        ncNova: nova ? { id: nova.id, numero: nova.numero ?? "sem número" } : null,
        tarefaId: p.tarefa.id,
      })
    ).catch(falhou);
  }

  // NC nova e resposta saem da mesma transação: mesma hora = nasceu agora; hora diferente = já existia.
  const nasceuAgora = nova && c.respondido_em && new Date(nova.criado_em).getTime() === new Date(c.respondido_em).getTime();
  if (!nasceuAgora) return;
  const { data: atrib } = await admin
    .from("tarefa_atribuicao")
    .select("user_id")
    .eq("tarefa_id", nova.id)
    .eq("papel", "responsavel")
    .is("removido_em", null);
  const responsaveis = new Set(((atrib ?? []) as { user_id: string }[]).map((a) => a.user_id));
  for (const u of p.usuarios) {
    if (!u.email || u.id === quemId || !responsaveis.has(u.id)) continue;
    Promise.resolve(
      notificarResponsavelNc({
        email: u.email,
        nome: u.nome,
        numero: nova.numero ?? "sem número",
        titulo: nova.titulo,
        quemPassou: quem,
        tarefaId: nova.id,
      })
    ).catch(falhou);
  }
}

/** Abertura, trocas de etapa e NC ligadas, em ordem. Erro vira aviso na tela, não lista vazia. */
export async function linhaDoTempoNc(tarefaId: string): Promise<LinhaDoTempoResultado> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("nc_linha_do_tempo", { p_tarefa: tarefaId });
  if (error) {
    logger.warn({ err: error, tarefaId }, "[nc.linhaDoTempoNc]");
    return { ok: false };
  }
  return { ok: true, itens: (data ?? []) as EventoNc[] };
}

export interface ContagemConversaNc {
  comentarios: number;
  anexos: number;
}

/** Quantos comentários e anexos cada NC tem, para o cartão. Erro de leitura só tira a contagem do cartão. */
export async function contarConversaNc(tarefaIds: string[]): Promise<Map<string, ContagemConversaNc>> {
  const mapa = new Map<string, ContagemConversaNc>();
  if (tarefaIds.length === 0) return mapa;
  const supabase = await createServerClient();
  const [comentarios, anexos] = await Promise.all([
    supabase
      .from("tarefa_comentario")
      .select("tarefa_id")
      .in("tarefa_id", tarefaIds)
      .is("excluido_em", null)
      .not("conteudo", "like", `${PREFIXO_OCORRENCIA_LOCALIZACAO}%`),
    supabase.from("anexo").select("entidade_id").eq("entidade_tipo", "tarefa").in("entidade_id", tarefaIds),
  ]);
  const erro = comentarios.error ?? anexos.error;
  if (erro) logger.warn({ err: erro }, "[nc.contarConversaNc]");
  const somar = (id: string, campo: keyof ContagemConversaNc) => {
    const c = mapa.get(id) ?? { comentarios: 0, anexos: 0 };
    c[campo] += 1;
    mapa.set(id, c);
  };
  for (const c of comentarios.data ?? []) somar(c.tarefa_id as string, "comentarios");
  for (const a of anexos.data ?? []) somar(a.entidade_id as string, "anexos");
  return mapa;
}

/** Ensaios repetidos de cada NC (0241), do mais antigo para o mais novo. Tolerante: erro devolve mapa vazio. */
export async function listRepeticoesNc(tarefaIds: string[]): Promise<Map<string, RepeticaoNc[]>> {
  const mapa = new Map<string, RepeticaoNc[]>();
  if (tarefaIds.length === 0) return mapa;
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("id, codigo_exibicao, status, repete_nc_id")
    .in("repete_nc_id", tarefaIds)
    .is("excluido_em", null)
    .order("criado_em", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[nc.listRepeticoesNc]");
    return mapa;
  }
  for (const l of data ?? []) {
    const nc = l.repete_nc_id as string;
    const r = { id: l.id as string, codigo: (l.codigo_exibicao as string | null) ?? null, status: l.status as RepeticaoNc["status"] };
    mapa.set(nc, [...(mapa.get(nc) ?? []), r]);
  }
  return mapa;
}

/** Id da ficha de ensaio que abriu a NC, ou nada quando a NC veio de outro lugar. */
export async function origemFichaDaNc(tarefaId: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("tarefa").select("origem_id, origem_href").eq("id", tarefaId).maybeSingle();
  if (error) logger.warn({ err: error }, "[nc.origemFichaDaNc]");
  const l = data as { origem_id?: string | null; origem_href?: string | null } | null;
  return l && ncVeioDeFicha(l) ? (l.origem_id ?? null) : null;
}

// ----------------------------------------------------------------------------
// Responsável da NC e fichas reprovadas sem NC (0230)
// ----------------------------------------------------------------------------

/**
 * Passa a NC para outra pessoa (gestor ou administrador, conferido pela action). A nova pessoa entra primeiro;
 * só depois as outras responsáveis ativas saem, para a NC nunca ficar sem responsável por falha no meio.
 * Elegível: membro da obra que vê relatórios e não é leitor (mesma regra da atribuição de NC).
 */
export async function transferirResponsavelNc(args: {
  tarefaId: string;
  novoUserId: string;
  porUserId: string;
}): Promise<ResultadoCancelamentoNc> {
  const supabase = await createServerClient();
  const { data: t } = await supabase
    .from("tarefa")
    .select("id, tenant_id, obra_id, etapa_nc, numero, titulo")
    .eq("id", args.tarefaId)
    .eq("origem_tipo", "nc")
    .is("excluido_em", null)
    .maybeSingle();
  const nc = t as { tenant_id: string; obra_id: string; etapa_nc: string; numero?: string | null; titulo?: string | null } | null;
  if (!nc) return { ok: false, error: "NC não encontrada ou sem permissão." };
  if (nc.etapa_nc === "encerrada" || nc.etapa_nc === "cancelada") {
    return { ok: false, error: "NC encerrada ou cancelada não muda mais." };
  }

  const membros = await listMembrosObra(nc.obra_id);
  const membro = membros.find((m) => m.user_id === args.novoUserId);
  if (!membro) return { ok: false, error: "Esta pessoa não participa desta obra." };
  const recusa = atribuicaoNcRecusada(membros, [args.novoUserId]);
  if (recusa) return { ok: false, error: recusa };
  if (membro.role === "leitor") return { ok: false, error: "Leitor não pode ser responsável por NC. Escolha outra pessoa." };

  const { error: upErr } = await supabase.from("tarefa_atribuicao").upsert(
    {
      tarefa_id: args.tarefaId,
      user_id: args.novoUserId,
      tenant_id: nc.tenant_id,
      papel: "responsavel",
      atribuido_por: args.porUserId,
      removido_em: null,
    },
    { onConflict: "tarefa_id,user_id" }
  );
  if (upErr) return { ok: false, error: translatePgError(upErr, "Falha ao trocar o responsável.") };

  const { error: baixaErr } = await supabase
    .from("tarefa_atribuicao")
    .update({ removido_em: new Date().toISOString() })
    .eq("tarefa_id", args.tarefaId)
    .eq("papel", "responsavel")
    .is("removido_em", null)
    .neq("user_id", args.novoUserId);
  if (baixaErr) return { ok: false, error: translatePgError(baixaErr, "Falha ao tirar o responsável anterior.") };

  // Avisa a nova pessoa. A troca já está gravada: falha de e-mail só fica no registro.
  if (membro.email && args.novoUserId !== args.porUserId) {
    const quem = membros.find((m) => m.user_id === args.porUserId)?.nome || "Um gestor da obra";
    Promise.resolve(
      notificarResponsavelNc({
        email: membro.email,
        nome: membro.nome,
        numero: nc.numero ?? "sem número",
        titulo: nc.titulo ?? "Não conformidade",
        quemPassou: quem,
        tarefaId: args.tarefaId,
      })
    ).catch((err: unknown) => logger.warn({ err, tarefaId: args.tarefaId }, "[nc.transferirResponsavelNc] aviso"));
  }
  return { ok: true };
}

export interface FichaReprovadaSemNc {
  id: string;
  codigo: string;
  feCode: string;
  obraId: string;
  obraNome: string;
  criadoEm: string;
}

/** Quantas fichas a lista de "reprovadas sem NC" lê de uma vez (as mais recentes) e quantas NC pergunta por consulta. */
const LIMITE_FICHAS_SEM_NC = 500;
const LOTE_IDS_NC = 100;

export interface FichasReprovadasSemNcResultado {
  fichas: FichaReprovadaSemNc[];
  /** Não deu para ler (ficha ou NC): a tela diz isso, em vez de mostrar lista vazia. */
  erro: boolean;
  /** A leitura bateu no limite: há ficha mais antiga que não entrou. */
  limitado: boolean;
}

/**
 * Fichas reprovadas, ou validadas com resultado Não conforme (DECISÃO-364), que não têm NC em aberto nem encerrada (nenhuma,
 * ou só cancelada). O resultado só existe dentro do cálculo salvo, então as validadas são lidas e filtradas aqui. É o que o quadro mostra
 * para o gestor ver ficha que ficou sem tratamento. Sem embed; lê as mais recentes (limite explícito) e pergunta
 * as NC em lotes. Erro de leitura volta como `erro: true`, nunca como lista vazia.
 */
export async function listFichasReprovadasSemNc(
  args: { obraId: string | null; limite?: number }
): Promise<FichasReprovadasSemNcResultado> {
  const limite = args.limite ?? LIMITE_FICHAS_SEM_NC;
  const falha: FichasReprovadasSemNcResultado = { fichas: [], erro: true, limitado: false };
  const supabase = await createServerClient();
  const ler = (status: "reprovado" | "validado") => {
    let q = supabase
      .from("ficha_en_saio")
      .select("id, codigo_exibicao, fe_code, obra, obra_id, criado_em, resultado_calc")
      .eq("status", status)
      .is("excluido_em", null)
      .order("criado_em", { ascending: false })
      .limit(limite);
    if (args.obraId) q = q.eq("obra_id", args.obraId);
    return q;
  };
  const [reprovadas, validadas] = await Promise.all([ler("reprovado"), ler("validado")]);
  const error = reprovadas.error ?? validadas.error;
  if (error) {
    logger.warn({ err: error }, "[nc.listFichasReprovadasSemNc]");
    return falha;
  }
  type Linha = {
    id: string; codigo_exibicao: string | null; fe_code: string; obra: string | null; obra_id: string; criado_em: string;
    resultado_calc: Record<string, unknown> | null;
  };
  const limitado = (reprovadas.data ?? []).length >= limite || (validadas.data ?? []).length >= limite;
  const fichas = [
    ...((reprovadas.data ?? []) as Linha[]),
    ...((validadas.data ?? []) as Linha[]).filter((f) => conformidadeDoCalculo(f.resultado_calc) === "nao_conforme"),
  ].sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  if (fichas.length === 0) return { fichas: [], erro: false, limitado: false };

  const cobertas = new Set<string>();
  for (let i = 0; i < fichas.length; i += LOTE_IDS_NC) {
    const { data: ncs, error: ncErr } = await supabase
      .from("tarefa")
      .select("origem_id, etapa_nc")
      .eq("origem_tipo", "nc")
      .in("origem_id", fichas.slice(i, i + LOTE_IDS_NC).map((f) => f.id))
      .is("excluido_em", null);
    if (ncErr) {
      logger.warn({ err: ncErr }, "[nc.listFichasReprovadasSemNc] ncs");
      return falha;
    }
    for (const n of (ncs ?? []) as { origem_id: string | null; etapa_nc: string | null }[]) {
      if (n.etapa_nc !== "cancelada" && n.origem_id) cobertas.add(n.origem_id);
    }
  }
  return {
    fichas: fichas
      .filter((f) => !cobertas.has(f.id))
      .map((f) => ({
        id: f.id,
        codigo: f.codigo_exibicao ?? f.id.slice(0, 8),
        feCode: f.fe_code,
        obraId: f.obra_id,
        obraNome: f.obra ?? "",
        criadoEm: f.criado_em,
      })),
    erro: false,
    limitado,
  };
}
