import { conformidadeDoCalculo } from "@/lib/ficha/conformidade";
import { logger } from "@/lib/logger";
import { classificarErroBanco, mensagemErroBanco, type ErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser, resolveUserContext } from "@/lib/auth";
import {
  exigeJustificativaFicha,
  exigeValidadorNaTransicao,
  ehValidadorFicha,
  ehDevolucao,
  FICHA_STATUS_LABEL,
  isFichaParecer,
  isFichaStatus,
  isFichaStatusTerminal,
  feLigaLote,
  MSG_SO_FE_COM_LOTE,
  podeTransitarFichaComRole,
  type FichaStatus,
  type UserContext,
} from "./status";
import { fecharCardSeFichasCompletas } from "@/lib/tarefa/card_lote/queries";
import { updateNfeStatus } from "@/lib/nfe/queries";
import { filtroLotesDaObra } from "@/lib/lote/escopo";
import type {
  FichaDetalheRow,
  FichaFilters,
  FichaInsertPayload,
  FichaListRow,
  FichaVersaoRow,
} from "./schema";
import { fichaToBadgeStatus, FICHA_STATUS_TERMINAIS } from "./status";
import type { FichaDecisaoRow } from "./decisao";
import type { FichaEmissaoRow } from "./emissao";
import type { FichaLigada } from "./repeticao";
import type { FichaFamilia } from "./schema";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { camposObrigatoriosVazios, getSpec, mensagemCompletude } from "@/lib/domain/ficha_catalogo/_helpers";

/** Quantos rótulos de campo vazio cabem na mensagem de recusa da validação. */
const MAX_CAMPOS_NA_MENSAGEM = 5;
import { criarNcAutomatica } from "@/lib/tarefa/nc/queries";
import { listFeCodesHabilitadas } from "@/lib/fe_habilitada/queries";
import { getGateEfetivo } from "@/lib/gate/queries";
import { calcularParaGravar } from "@/lib/ficha/calculo";
import { recalcularFichasDaGmm } from "@/lib/ficha/recalculo_gmm";
import { conferirTraco } from "@/lib/ficha/traco";
import { fraseDaAmostra, recusaDaAmostra } from "@/lib/amostra_campo/recusa";
import { MSG_MUDOU_DEPOIS_DE_ASSINADA, RECUSA_MUDOU_DEPOIS, RECUSA_SEM_ASSINATURA, recusaDaAssinatura } from "@/lib/ficha/assinatura";

/**
 * Queries server-only para Ficha de Ensaio (T-40.0).
 *
 * Padrão espelhado em `lib/trecho/aplicacao/queries.ts` (T-28+T-29):
 *   - `requireUser` para mutations
 *   - RLS filtra por tenant+obra automaticamente
 *   - `obra_id` reforça o escopo ativo do cookie
 *   - Retorna [] / null / {error} em falha — nunca lança para o cliente
 *
 * State machine (`podeTransitarFichaComRole`) é enforced server-side em
 * `updateFichaStatus` — defense in depth com a policy `ficha_write`
 * refine (mig 0017) que bloqueia mudanças para status terminais sem papel
 * de validador (admin OU gestor obra).
 *
 * UserContext (is_tenant_admin, is_gestor_obra) é resolvido aqui via 2
 * queries (app_user + obra_empreiteira spot_check) e passado ao helper
 * `podeTransitarFichaComRole` — mesma estratégia que T-16.y status actions.
 */

// ----------------------------------------------------------------------------
// LIST — listFichas (com filtros)
// ----------------------------------------------------------------------------

/**
 * Lista fichas da obra ativa, ordenadas por data_ensaio DESC.
 *
 * Filtros opcionais (URL searchParams via `parseFichaFilters`):
 *   - familia / status / dataInicio / dataFim / feCode
 *
 * Retorna [] em erro — nunca lança para o cliente.
 */
export async function listFichas(
  /** `null` = sem filtro de obra: a lista do laboratório (0227), em que a RLS já limita à concessão dele. */
  obraId: string | null,
  filters: FichaFilters
): Promise<FichaListRow[]> {
  const supabase = await createServerClient();

  let query = supabase
    .from("ficha_en_saio")
    .select(
      `
      id, unique_id, codigo_exibicao, fe_code, familia, variante,
      unidade, obra, obra_id, estaca_km, contrato, rodovia,
      data_coleta, data_ensaio,
      status, parecer, versao, criado_em, resultado_calc
      `
    )
    .is("excluido_em", null)
    .order("data_ensaio", { ascending: false })
    .order("criado_em", { ascending: false });
  if (obraId !== null) query = query.eq("obra_id", obraId);

  if (filters.familia) {
    query = query.eq("familia", filters.familia);
  }
  if (filters.status) {
    query = query.eq("status", filters.status);
  }
  if (filters.feCode) {
    query = query.eq("fe_code", filters.feCode);
  }
  if (filters.dataInicio) {
    query = query.gte("data_ensaio", filters.dataInicio);
  }
  if (filters.dataFim) {
    query = query.lte("data_ensaio", filters.dataFim);
  }
  if (filters.rodovia) {
    query = query.eq("rodovia", filters.rodovia);
  }

  const { data, error } = await query;

  if (error) {
    logger.warn({ err: error }, "[ficha.listFichas]");
    return [];
  }
  if (!data) return [];

  const linhas = data.map((r) => {
    const status: FichaStatus = isFichaStatus(r.status as string)
      ? (r.status as FichaStatus)
      : "rascunho";
    return {
      id: r.id as string,
      unique_id: (r.unique_id as string | null) ?? null,
      codigo_exibicao: (r.codigo_exibicao as string | null) ?? null,
      fe_code: r.fe_code as string,
      familia: r.familia as FichaFamilia,
      variante: (r.variante as string | null) ?? null,
      unidade: r.unidade as string,
      obra: r.obra as string,
      obra_id: (r.obra_id as string | null | undefined) ?? undefined,
      estaca_km: r.estaca_km as string,
      contrato: r.contrato as string,
      data_coleta: r.data_coleta as string,
      data_ensaio: r.data_ensaio as string,
      status,
      parecer:
        r.parecer && isFichaParecer(r.parecer as string)
          ? (r.parecer as never)
          : null,
      versao: (r.versao as number) ?? 1,
      badge_status: fichaToBadgeStatus(status),
      criado_em: r.criado_em as string,
      rodovia: (r.rodovia as string | null) ?? null,
      conformidade: conformidadeDoCalculo(r.resultado_calc as Record<string, unknown> | null),
    };
  });
  // A conformidade sai do cálculo salvo (jsonb), então o filtro roda depois da leitura (T-234).
  return filters.conformidade ? linhas.filter((l) => l.conformidade === filters.conformidade) : linhas;
}

// ----------------------------------------------------------------------------
// GET — getFichaById
// ----------------------------------------------------------------------------

/**
 * Busca ficha por id (escopo: obra ativa). RLS valida acesso.
 *
 * Retorna null se não encontrar (inclui acesso negado por RLS).
 */
export async function getFichaById(
  fichaId: string,
  obraId: string
): Promise<FichaDetalheRow | null> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select(
      `
      id, unique_id, codigo_exibicao, fe_code, familia, variante,
      unidade, obra, rodovia, pista, registro_num, estaca_km,
      faixa, posicao, hora_ensaio, contrato,
      data_coleta, data_ensaio,
      atributos, resultado_bruto, resultado_calc, limites_aplicados, inconsistencias,
      status, parecer, versao, motivo_reprovacao,
      coletado_por, ensaiado_por, validado_por, validado_em,
      ensaio_id, projeto_dosagem_id, lote_usinagem_id, etapa_obra_id,
      nfe_id, nfe:nota_fiscal(numero),
      criado_por, criado_em, atualizado_em
      `
    )
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[ficha.getFichaById]");
    return null;
  }

  const status: FichaStatus = isFichaStatus(data.status as string)
    ? (data.status as FichaStatus)
    : "rascunho";

  return {
    id: data.id as string,
    unique_id: (data.unique_id as string | null) ?? null,
    codigo_exibicao: (data.codigo_exibicao as string | null) ?? null,
    fe_code: data.fe_code as string,
    familia: data.familia as FichaFamilia,
    variante: (data.variante as string | null) ?? null,
    unidade: data.unidade as string,
    obra: data.obra as string,
    rodovia: (data.rodovia as string | null) ?? null,
    pista: (data.pista as string | null) ?? null,
    registro_num: (data.registro_num as string | null) ?? null,
    estaca_km: data.estaca_km as string,
    faixa: (data.faixa as string | null) ?? null,
    posicao: (data.posicao as string | null) ?? null,
    hora_ensaio: (data.hora_ensaio as string | null) ?? null,
    contrato: data.contrato as string,
    data_coleta: data.data_coleta as string,
    data_ensaio: data.data_ensaio as string,
    atributos: (data.atributos as Record<string, unknown>) ?? {},
    resultado_bruto: (data.resultado_bruto as Record<string, unknown>) ?? {},
    resultado_calc:
      (data.resultado_calc as Record<string, unknown> | null) ?? null,
    limites_aplicados: (data.limites_aplicados as Record<string, number> | null) ?? null,
    inconsistencias:
      (data.inconsistencias as FichaDetalheRow["inconsistencias"]) ?? null,
    status,
    parecer:
      data.parecer && isFichaParecer(data.parecer as string)
        ? (data.parecer as never)
        : null,
    versao: (data.versao as number) ?? 1,
    motivo_reprovacao: (data.motivo_reprovacao as string | null) ?? null,
    coletado_por: (data.coletado_por as string | null) ?? null,
    ensaiado_por: (data.ensaiado_por as string | null) ?? null,
    validado_por: (data.validado_por as string | null) ?? null,
    validado_em: (data.validado_em as string | null) ?? null,
    ensaio_id: (data.ensaio_id as string | null) ?? null,
    projeto_dosagem_id: (data.projeto_dosagem_id as string | null) ?? null,
    lote_usinagem_id: (data.lote_usinagem_id as string | null) ?? null,
    nfe_id: (data.nfe_id as string | null) ?? null,
    nfe_numero: extractNfeNumero(data.nfe),
    criado_por: (data.criado_por as string | null) ?? null,
    criado_em: data.criado_em as string,
    atualizado_em: data.atualizado_em as string,
    badge_status: fichaToBadgeStatus(status),
  };
}

// ----------------------------------------------------------------------------
// VERSÕES — listVersoesByFichaId (timeline)
// ----------------------------------------------------------------------------

/**
 * Lista versões históricas de uma ficha (timeline em /fichas/[id]).
 *
 * A policy `ficha_versao_select` (0011) garante que o usuário só vê versões
 * de fichas que tem acesso (subquery em `ficha_en_saio`).
 */
export async function listVersoesByFichaId(
  fichaId: string
): Promise<FichaVersaoRow[]> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("ficha_en_saio_versao")
    .select(
      `id, versao, atributos, resultado_bruto, resultado_calc,
       alterado_por, alterado_em, motivo`
    )
    .eq("ficha_id", fichaId)
    .order("versao", { ascending: false });

  if (error) {
    logger.warn({ err: error }, "[ficha.listVersoesByFichaId]");
    return [];
  }
  if (!data) return [];

  // T-248: o histórico mostra o nome do autor, não o id. Falha na leitura só deixa o nome nulo.
  const ids = [...new Set(data.map((r) => r.alterado_por as string | null).filter((x): x is string => !!x))];
  const nomes = new Map<string, string>();
  if (ids.length > 0) {
    const { data: usuarios, error: erroNomes } = await supabase.from("app_user").select("id, nome").in("id", ids);
    if (erroNomes) logger.warn({ err: erroNomes }, "[ficha.listVersoesByFichaId.nomes]");
    for (const u of usuarios ?? []) if (u.nome) nomes.set(u.id as string, u.nome as string);
  }

  return data.map((r) => ({
    id: r.id as string,
    versao: r.versao as number,
    atributos: (r.atributos as Record<string, unknown>) ?? {},
    resultado_bruto: (r.resultado_bruto as Record<string, unknown>) ?? {},
    resultado_calc:
      (r.resultado_calc as Record<string, unknown> | null) ?? null,
    alterado_por: (r.alterado_por as string | null) ?? null,
    alterado_por_nome: nomes.get(r.alterado_por as string) ?? null,
    alterado_em: r.alterado_em as string,
    motivo: (r.motivo as string | null) ?? null,
  }));
}

// ----------------------------------------------------------------------------
// DECISÕES — listDecisoesByFichaId (0182_ficha_decisao)
// ----------------------------------------------------------------------------

/**
 * Histórico de decisões da ficha (cada mudança de status, com autor, instante e justificativa), do mais antigo
 * para o mais novo, e o instante em que o registro começou (`ficha_decisao_desde()`).
 *
 * A RLS de `ficha_decisao` (política da ficha + `so_quem_ve_relatorios`) decide quem lê; o laboratório lê as das fichas dele
 * (0240); fiscal da usina e apontador
 * recebem lista vazia. O nome do autor só vem se `app_user` deixar quem lê ver aquele usuário; senão fica nulo e
 * a tela mostra rótulo neutro (nenhum e-mail sai daqui). Falha de leitura → lista vazia, sem lançar.
 */
export async function listDecisoesByFichaId(
  fichaId: string
): Promise<{ decisoes: FichaDecisaoRow[]; desde: string | null }> {
  const supabase = await createServerClient();

  // O instante de início do registro não depende da lista: as duas leituras saem juntas.
  const [{ data, error }, { data: desde, error: erroDesde }] = await Promise.all([
    supabase
      .from("ficha_decisao")
      .select("id, de_status, para_status, justificativa, feito_por, origem, feito_em")
      .eq("ficha_id", fichaId)
      .order("feito_em", { ascending: true }),
    supabase.rpc("ficha_decisao_desde"),
  ]);

  if (error) {
    logger.warn({ err: error }, "[ficha.listDecisoesByFichaId]");
    return { decisoes: [], desde: null };
  }

  const ids = [...new Set((data ?? []).map((r) => r.feito_por as string | null).filter((x): x is string => !!x))];
  const nomes = new Map<string, string>();
  if (ids.length > 0) {
    const { data: usuarios, error: erroNomes } = await supabase.from("app_user").select("id, nome").in("id", ids);
    if (erroNomes) logger.warn({ err: erroNomes }, "[ficha.listDecisoesByFichaId.nomes]");
    for (const u of usuarios ?? []) if (u.nome) nomes.set(u.id as string, u.nome as string);
  }

  if (erroDesde) logger.warn({ err: erroDesde }, "[ficha.listDecisoesByFichaId.desde]");

  return {
    decisoes: (data ?? []).map((r) => ({
      id: r.id as string,
      de_status: r.de_status as string,
      para_status: r.para_status as string,
      justificativa: (r.justificativa as string | null) ?? null,
      feito_por: (r.feito_por as string | null) ?? null,
      feito_por_nome: nomes.get(r.feito_por as string) ?? null,
      origem: r.origem as FichaDecisaoRow["origem"],
      feito_em: r.feito_em as string,
    })),
    desde: typeof desde === "string" ? desde : null,
  };
}

/**
 * Registra um PDF emitido antes da validação (0228). Quem, quando, situação e versão vêm do banco (`auth.uid()`,
 * relógio e a própria ficha). Devolve `false` se o banco recusar ou não confirmar: a rota então não entrega o arquivo.
 */
export async function registrarEmissaoFicha(fichaId: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("registrar_emissao_ficha", { p_ficha: fichaId });
  if (error) {
    logger.warn({ err: error }, "[ficha.registrarEmissaoFicha]");
    return false;
  }
  return Boolean(data);
}

/** Nome de quem emite ou validou, para o PDF e a planilha. Sem nome ou com erro: nulo (sai o rótulo neutro). */
export async function nomeDoUsuario(userId: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("app_user").select("nome").eq("id", userId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[ficha.nomeDoUsuario]");
    return null;
  }
  return (data as { nome?: string | null } | null)?.nome || null;
}

/**
 * Emissões de PDF não validado da ficha, em ordem cronológica. A RLS decide quem lê (quem vê a ficha, inclusive o
 * laboratório das obras dele). Nome do autor como em `listDecisoesByFichaId`. Falha → lista vazia, sem lançar.
 */
export async function listEmissoesByFichaId(fichaId: string): Promise<FichaEmissaoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_emissao")
    .select("id, ficha_status, ficha_versao, emitido_por, emitido_em")
    .eq("ficha_id", fichaId)
    .order("emitido_em", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[ficha.listEmissoesByFichaId]");
    return [];
  }
  const ids = [...new Set((data ?? []).map((r) => r.emitido_por as string))];
  const nomes = new Map<string, string>();
  if (ids.length > 0) {
    const { data: usuarios, error: erroNomes } = await supabase.from("app_user").select("id, nome").in("id", ids);
    if (erroNomes) logger.warn({ err: erroNomes }, "[ficha.listEmissoesByFichaId.nomes]");
    for (const u of usuarios ?? []) if (u.nome) nomes.set(u.id as string, u.nome as string);
  }
  return (data ?? []).map((r) => ({
    id: r.id as string,
    ficha_status: r.ficha_status as string,
    ficha_versao: r.ficha_versao as number,
    emitido_por: r.emitido_por as string,
    emitido_por_nome: nomes.get(r.emitido_por as string) ?? null,
    emitido_em: r.emitido_em as string,
  }));
}

/**
 * Ensaio repetido (0241): a ficha que esta repete e as que a repetiram, só as que a RLS mostra. Falha → sem ligação, sem lançar.
 */
export async function getRepeticaoDaFicha(fichaId: string): Promise<{ repete: FichaLigada | null; repetidaPor: FichaLigada[] }> {
  const supabase = await createServerClient();
  const colunas = "id, codigo_exibicao, status";
  type Linha = { id: string; codigo_exibicao: string | null; status: string };
  const ligada = (l: Linha): FichaLigada => ({ id: l.id, codigo: l.codigo_exibicao, status: l.status as FichaStatus });
  const antiga = async () => {
    const { data, error } = await supabase.from("ficha_en_saio").select("repete_ficha_id").eq("id", fichaId).maybeSingle();
    const origem = (data as { repete_ficha_id?: string | null } | null)?.repete_ficha_id;
    return error || !origem ? { data: null, error } : supabase.from("ficha_en_saio").select(colunas).eq("id", origem).maybeSingle();
  };
  const [repete, novas] = await Promise.all([
    antiga(),
    supabase.from("ficha_en_saio").select(colunas).eq("repete_ficha_id", fichaId).is("excluido_em", null).order("criado_em", { ascending: true }),
  ]);
  const erro = repete.error ?? novas.error;
  if (erro) logger.warn({ err: erro }, "[ficha.getRepeticaoDaFicha]");
  return {
    repete: repete.data ? ligada(repete.data as unknown as Linha) : null,
    repetidaPor: ((novas.data ?? []) as unknown as Linha[]).map(ligada),
  };
}

// ----------------------------------------------------------------------------
// CREATE — createFicha
// ----------------------------------------------------------------------------

/**
 * Cria nova ficha de ensaio.
 *
 *   - `tenant_id` resolvido via `app_user.tenant_id` (single-tenant por user).
 *   - `criado_por` = user.id (auth.uid()).
 *   - `status` defaults to 'rascunho' no DB (CHECK constraint).
 *   - `unique_id` gerado pelo trigger BEFORE INSERT (fn_ficha_unique_id).
 *
 * Retorna `{ id, unique_id }` em sucesso ou `{ error }` em falha.
 */
export async function createFicha(
  obraId: string,
  payload: FichaInsertPayload
): Promise<{
  id?: string;
  unique_id?: string | null;
  error?: string;
  /** Classe da falha, para quem reenvia sozinho. Ausente em `error` = regra da ficha: repetir não adianta. */
  falha?: ErroBanco;
}> {
  const supabase = await createServerClient();
  const user = await requireUser();

  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.", falha: "sessao" };
  }

  // P3 — defense in depth: a UI de /fichas/nova já esconde FEs desabilitadas
  // pra obra, mas a API não pode confiar só nisso (sem FK fe_code no banco).
  const feCodesHabilitados = await listFeCodesHabilitadas(obraId);
  if (!feCodesHabilitados.includes(payload.fe_code)) {
    return { error: `FE ${payload.fe_code} não está habilitada para esta obra.` };
  }

  if (payload.lote_usinagem_id) {
    const lote = await loteDaObra(supabase, payload.lote_usinagem_id, obraId);
    if (lote.erro) return { error: lote.erro };
  }

  if (payload.projeto_dosagem_id) {
    const traco = await conferirTraco(obraId, payload.projeto_dosagem_id);
    if (traco.erro) return { error: traco.erro, ...(traco.naoLido ? { falha: "outro" as const } : {}) };
  }

  // T-227 S4.9: a ficha já nasce com o cálculo (mesmo vazio de dados).
  const calculo = await calculoParaGravar({
    feCode: payload.fe_code,
    variante: payload.variante,
    obraId,
    projetoDosagemId: payload.projeto_dosagem_id,
    atributos: payload.atributos,
    resultadoBruto: payload.resultado_bruto,
  });

  const { data, error } = await supabase
    .from("ficha_en_saio")
    .insert({
      tenant_id: tenantId,
      obra_id: obraId,
      fe_code: payload.fe_code,
      familia: payload.familia,
      variante: payload.variante,
      unidade: payload.unidade,
      obra: payload.obra,
      rodovia: payload.rodovia,
      pista: payload.pista,
      registro_num: payload.registro_num,
      estaca_km: payload.estaca_km,
      faixa: payload.faixa,
      posicao: payload.posicao,
      hora_ensaio: payload.hora_ensaio,
      contrato: payload.contrato,
      data_coleta: payload.data_coleta,
      data_ensaio: payload.data_ensaio,
      atributos: payload.atributos,
      resultado_bruto: payload.resultado_bruto,
      // Depois do corpo: a densidade máxima do ensaio do mesmo traço já entra na ficha nova.
      ...calculo,
      etapa_obra_id: payload.etapa_obra_id,
      comentario_etapa: payload.comentario_etapa,
      ensaio_id: payload.ensaio_id,
      projeto_dosagem_id: payload.projeto_dosagem_id,
      lote_usinagem_id: payload.lote_usinagem_id,
      nfe_id: payload.nfe_id,
      criado_por: user.id,
      ...(payload.id ? { id: payload.id } : {}),
      ...(payload.repete_nc_id ? { repete_nc_id: payload.repete_nc_id } : {}),
      ...(payload.amostra_campo_id ? { amostra_campo_id: payload.amostra_campo_id } : {}),
      // status não enviado — DB default 'rascunho'
    })
    .select("id, unique_id")
    .single();

  if (error || !data?.id) {
    logger.warn({ err: error }, "[ficha.createFicha]");
    return { error: fraseDaAmostra(error) ?? mensagemErroBanco(error, MSG_ERRO), falha: error ? classificarErroBanco(error) : "outro" };
  }

  return { id: data.id as string, unique_id: data.unique_id as string | null };
}

const MSG_LOTE_FORA_DA_OBRA = "Lote não encontrado nesta obra.";

/** Confere o lote na obra. Erro de banco NÃO vira "lote de outra obra": volta com a frase do banco. */
async function loteDaObra(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  loteId: string,
  obraId: string
): Promise<{ erro?: string }> {
  const { data, error } = await supabase
    .from("lote_usinagem")
    .select("id")
    .eq("id", loteId)
    // T-250 fatia 3: lote antigo da obra OU lote novo de usina que atende a obra.
    .or(await filtroLotesDaObra(supabase, obraId))
    .maybeSingle();
  if (error) {
    logger.warn({ err: error, loteId, obraId }, "[ficha.loteDaObra]");
    return { erro: mensagemErroBanco(error, MSG_ERRO) };
  }
  if (data) return {};
  // 0227: o laboratório não lê `lote_usinagem`; confere na visão mínima dele (para os outros papéis a visão volta vazia).
  const { data: visto } = await supabase
    .from("vw_laboratorio_lote")
    .select("id")
    .eq("id", loteId)
    .eq("obra_id", obraId)
    .maybeSingle();
  return visto ? {} : { erro: MSG_LOTE_FORA_DA_OBRA };
}

/**
 * Liga (ou desliga, `null`) a ficha FE20/FE22 a um lote de usinagem da MESMA
 * obra (T-227 S4.8, DECISÃO-66). Ficha terminal não troca de lote.
 */
export async function updateFichaLote(
  fichaId: string,
  obraId: string,
  loteId: string | null
): Promise<{ error?: string; /** Lote que a ficha tinha antes (para revalidar a tela dele). */ anterior?: string | null }> {
  const supabase = await createServerClient();
  await requireUser();
  const { data: ficha, error: fichaErr } = await supabase
    .from("ficha_en_saio")
    .select("id, status, fe_code, lote_usinagem_id")
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();
  if (fichaErr) {
    logger.warn({ err: fichaErr, fichaId, obraId }, "[ficha.updateFichaLote] ficha");
    return { error: mensagemErroBanco(fichaErr, MSG_ERRO) };
  }
  if (!ficha) return { error: "Ficha não encontrada nesta obra ou acesso negado." };
  if (isFichaStatusTerminal(String(ficha.status))) {
    return { error: "Esta ficha foi finalizada (somente leitura); o lote não pode mudar." };
  }
  if (!feLigaLote(String(ficha.fe_code))) {
    return { error: MSG_SO_FE_COM_LOTE };
  }
  if (loteId) {
    const lote = await loteDaObra(supabase, loteId, obraId);
    if (lote.erro) return { error: lote.erro };
  }
  const { data: gravada, error } = await supabase
    .from("ficha_en_saio")
    .update({ lote_usinagem_id: loteId })
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .not("status", "in", `(${FICHA_STATUS_TERMINAIS.join(",")})`)
    .select("id")
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[ficha.updateFichaLote]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  if (!gravada) return { error: "A ficha mudou de status; recarregue a página." };
  return { anterior: (ficha.lote_usinagem_id as string | null) ?? null };
}

/** Liga a ficha à amostra colhida (0254) ou solta (`null`). Obra, material e quem pode são conferidos no banco. */
export async function updateFichaAmostra(fichaId: string, obraId: string, amostraId: string | null): Promise<{ error?: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .update({ amostra_campo_id: amostraId })
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .not("status", "in", `(${FICHA_STATUS_TERMINAIS.join(",")})`)
    .select("id")
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[ficha.updateFichaAmostra]");
    return { error: recusaDaAmostra(error) };
  }
  return data ? {} : { error: "A ficha foi finalizada ou não está nesta obra. Recarregue a página." };
}

/** Cálculo a gravar; falha de cálculo não impede criar/mudar status (fica no log). */
async function calculoParaGravar(
  args: Parameters<typeof calcularParaGravar>[0]
): Promise<Partial<Awaited<ReturnType<typeof calcularParaGravar>>>> {
  try {
    return await calcularParaGravar(args);
  } catch (err) {
    logger.warn({ err, feCode: args.feCode }, "[ficha.calculoParaGravar]");
    return {};
  }
}

// ----------------------------------------------------------------------------
// UPDATE STATUS — updateFichaStatus (state machine)
// ----------------------------------------------------------------------------

/**
 * Atualiza status de uma ficha (state machine).
 *
 * Defense in depth (3 camadas):
 *   1. **TS state machine** (`podeTransitarFichaComRole`) — verifica se a
 *      transição `atual → destino` é permitida E se o user tem papel.
 *   2. **SQL RLS** (policy `ficha_write` refine em 0017) — bloqueia UPDATE
 *      para status terminais (`validado`/`reprovado`/`repetido`) sem papel
 *      de validador (admin OU gestor obra).
 *   3. **CHECK constraint** em `status` — garante valor canônico.
 *
 * Justificativa obrigatória (≥20 chars) é enforced AQUI (queries.ts), não
 * no zod, porque é regra semântica dependente do destino. Espelha o
 * pattern `exigeJustificativaPeriodo` de `updatePeriodoStatus` (T-29.B).
 *
 * Campos opcionais:
 *   - `justificativa`  — exigida quando destino ∈ {descartado, reprovado, repetido}.
 *   - `parecer`        — preenchido quando destino é validado/reprovado/repetido.
 *   - `motivo_reprovacao` — guarda o texto da última decisão com justificativa; validar sem justificativa limpa.
 *   - `devolucao`      — "Devolver para correção": só quem valida; volta a rascunho com motivo, sem NC.
 *
 * Retorna `{ id, status }` em sucesso ou `{ error }` em falha.
 */
export async function updateFichaStatus(
  fichaId: string,
  obraId: string,
  novoStatus: FichaStatus,
  opts?: {
    justificativa?: string;
    parecer?: "aprovado" | "reprovado" | "repetir" | "em_analise";
    /** Só age se a ficha ainda estiver neste status (ação em lote: lista pode estar velha). */
    apenasDe?: FichaStatus;
    devolucao?: boolean;
  }
): Promise<{ id?: string; status?: FichaStatus; error?: string; /** Lote da ficha (a média dele muda com o status). */ loteId?: string | null }> {
  const supabase = await createServerClient();
  const user = await requireUser();

  // 1. Busca status atual + obra_id (RLS filtra por tenant+obra). Colunas
  // extras (fe_code/unique_id/rodovia/estaca_km/contrato) alimentam a
  // descrição automática da NC quando o destino é 'reprovado' — sem 2ª
  // query.
  const { data: ficha, error: fichaErr } = await supabase
    .from("ficha_en_saio")
    .select("id, status, versao, fe_code, variante, atributos, projeto_dosagem_id, lote_usinagem_id, resultado_bruto, resultado_calc, unique_id, codigo_exibicao, rodovia, estaca_km, contrato, nfe_id")
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();

  if (fichaErr || !ficha) {
    return {
      error: "Ficha não encontrada nesta obra ou acesso negado.",
    };
  }

  const statusAtual: FichaStatus = isFichaStatus(ficha.status as string)
    ? (ficha.status as FichaStatus)
    : "rascunho";

  if (opts?.apenasDe && statusAtual !== opts.apenasDe) {
    return {
      error: `A ficha mudou de status (agora "${FICHA_STATUS_LABEL[statusAtual]}"). Atualize a lista.`,
    };
  }

  // 2. Resolve UserContext (is_tenant_admin, is_gestor_obra).
  const userCtx = await resolveUserContext(supabase, user.id, obraId);

  // 3. Verifica state machine + role.
  if (!podeTransitarFichaComRole(statusAtual, novoStatus, userCtx)) {
    if (exigeValidadorNaTransicao(statusAtual, novoStatus) && !ehValidadorFicha(userCtx)) {
      return {
        error:
          "Transição exige papel de validador (admin da organização ou gestor da obra).",
      };
    }
    return {
      error: `A mudança de "${FICHA_STATUS_LABEL[statusAtual]}" para "${FICHA_STATUS_LABEL[novoStatus]}" não é permitida para esta ficha.`,
    };
  }

  // 3b. Devolver para correção: só quem valida, e sempre com motivo (é o que o laboratório lê para corrigir).
  const devolve = ehDevolucao(statusAtual, novoStatus, ehValidadorFicha(userCtx));
  if (opts?.devolucao && !devolve) {
    return { error: "Só o validador (admin da organização ou gestor da obra) devolve a ficha para correção." };
  }
  if (devolve && (opts?.justificativa ?? "").trim().length < 20) {
    return { error: "Informe o motivo da devolução (mínimo 20 caracteres)." };
  }

  // 4. Justificativa obrigatória para destinos de gestão/qualidade.
  // P4: só o destino "validado" consulta gate_regra (gate `validar_ficha`,
  // cascata tenant→obra); os outros 3 ficam hardcoded.
  const gateValidarFicha =
    novoStatus === "validado" ? await getGateEfetivo(obraId, "validar_ficha") : undefined;
  if (
    exigeJustificativaFicha(novoStatus, gateValidarFicha) &&
    (!opts?.justificativa || opts.justificativa.trim().length < 20)
  ) {
    return {
      error: `Justificativa obrigatória (mínimo 20 caracteres) para status ${novoStatus}.`,
    };
  }

  // T-227 S4.9: o cálculo é gravado em toda mudança de status (fecha a T-249). A densidade máxima vem do ensaio que vale
  // agora, menos em ficha encerrada que segue encerrada (o laudo emitido não muda).
  const calculo = await calculoParaGravar({
    feCode: String(ficha.fe_code ?? ""),
    variante: (ficha.variante as string | null) ?? null,
    obraId,
    projetoDosagemId: (ficha.projeto_dosagem_id as string | null) ?? null,
    atributos: (ficha.atributos as Record<string, unknown> | null) ?? {},
    resultadoBruto: (ficha.resultado_bruto as Record<string, unknown> | null) ?? {},
    manterGmm: isFichaStatusTerminal(statusAtual) && isFichaStatusTerminal(novoStatus),
  });

  // 4b. Completude (T-204): o auto-save aceita rascunho parcial, então a
  // ficha catalogada só é validada com todos os obrigatórios preenchidos.
  if (novoStatus === "validado") {
    const spec = getSpec(
      String(ficha.fe_code ?? ""),
      (ficha.variante as string | null) ?? undefined
    );
    const vazios = spec
      ? camposObrigatoriosVazios(
          spec,
          calculo.resultado_bruto ?? (ficha.resultado_bruto as Record<string, unknown> | null) ?? {}
        )
      : [];
    if (vazios.length > 0) {
      return { error: mensagemCompletude(spec!, vazios, MAX_CAMPOS_NA_MENSAGEM) };
    }
  }

  // 5. Monta patch.
  const patch: Record<string, unknown> = { status: novoStatus, ...calculo };

  if (opts?.parecer && isFichaParecer(opts.parecer)) {
    patch.parecer = opts.parecer;
  }

  if (opts?.justificativa && opts.justificativa.trim().length > 0) {
    // Grava justificativa como motivo_reprovacao (coluna existente no DB).
    // Para descartado/repetido, reutilizamos o campo como histórico textual.
    patch.motivo_reprovacao = opts.justificativa.trim();
  } else if (novoStatus === "validado") {
    // O motivo de uma devolução anterior não pode aparecer como justificativa da validação; ele segue no histórico de decisões.
    patch.motivo_reprovacao = null;
  }

  // Seta validado_por/validado_em quando destino é terminal de validação.
  if (novoStatus === "validado") {
    patch.validado_por = user.id;
    patch.validado_em = new Date().toISOString();
    if (!opts?.parecer) {
      patch.parecer = "aprovado";
    }
  } else if (
    novoStatus === "reprovado" ||
    novoStatus === "repetido"
  ) {
    // Limpa validado_em se reabrindo uma ficha que estava validada.
    patch.validado_em = null;
    patch.validado_por = null;
  }

  // 6. UPDATE condicional (T-214 B-05): só vale se o status ainda for o lido
  // no passo 1. Duas pessoas ao mesmo tempo não fazem transição fora da
  // máquina de estados — a segunda recebe 0 linha e é recusada.
  const base = supabase
    .from("ficha_en_saio")
    .update(patch)
    .eq("id", fichaId)
    .eq("obra_id", obraId);
  let condicional = ficha.status == null ? base.is("status", null) : base.eq("status", ficha.status);
  // A densidade máxima regrava os dados da ficha: se alguém gravou uma célula depois da leitura, a mudança é recusada.
  if (calculo.resultado_bruto) condicional = condicional.eq("versao", ficha.versao);
  const { data: gravada, error: updateErr } = await condicional.select("id").maybeSingle();

  if (updateErr) {
    logger.warn({ err: updateErr }, "[ficha.updateFichaStatus]");
    // 0259: assinado foi um resultado, e o que vale agora é outro. Grava só o cálculo (o banco anula a assinatura), para o
    // laboratorista ver o resultado novo e assinar de novo.
    if (updateErr.message === RECUSA_MUDOU_DEPOIS) {
      const { error: erroCalculo } = await supabase
        .from("ficha_en_saio")
        .update(calculo)
        .eq("id", fichaId)
        .eq("obra_id", obraId)
        .eq("status", statusAtual)
        .eq("versao", ficha.versao);
      if (erroCalculo) logger.warn({ err: erroCalculo, fichaId }, "[ficha.updateFichaStatus] cálculo depois da assinatura");
      return { error: MSG_MUDOU_DEPOIS_DE_ASSINADA };
    }
    if (updateErr.message === RECUSA_SEM_ASSINATURA) {
      return { error: "Falta a assinatura do laboratorista responsável. Veja a seção Assinatura do laudo, nesta ficha." };
    }
    return { error: fraseDaAmostra(updateErr) ?? mensagemErroBanco(updateErr, MSG_ERRO) };
  }
  if (!gravada) {
    return { error: "A ficha mudou de status ou de dados enquanto você trabalhava. Recarregue a página e tente de novo." };
  }

  // 7. Reprovar, ou validar com resultado Não conforme (DECISÃO-364), abre NC automaticamente (funil Control S3). Best-effort:
  // a transição da ficha JÁ aconteceu — uma falha aqui não desfaz o status,
  // só fica registrada em log (mesmo espírito dos e-mails de notificação
  // do resto do app, que também não bloqueiam a operação principal).
  const calc = (patch.resultado_calc ?? ficha.resultado_calc) as Record<string, unknown> | null | undefined;
  const validadaNaoConforme = novoStatus === "validado" && conformidadeDoCalculo(calc) === "nao_conforme";
  if (novoStatus === "reprovado" || validadaNaoConforme) {
    const feTitulo = FICHA_CATALOG[ficha.fe_code as string]?.titulo ?? (ficha.fe_code as string);
    const nc = await criarNcAutomatica({
      obraId,
      fichaId,
      titulo: buildNcTitulo(ficha as NcFichaContexto, validadaNaoConforme),
      descricao: buildNcDescricao(ficha as NcFichaContexto, feTitulo, opts?.justificativa),
      criadoPor: user.id,
    });
    if (!nc.ok) {
      logger.warn({ err: nc.error, fichaId }, "[ficha.updateFichaStatus] falha ao abrir NC");
    }
  }

  // 8. Ficha terminal fecha o card de saída de lote se TODAS as fichas
  // correlacionadas (tarefa_ficha) também estiverem terminais (funil
  // control-usina) — best-effort, não desfaz a transição em caso de falha.
  if (isFichaStatusTerminal(novoStatus)) {
    try {
      await fecharCardSeFichasCompletas(fichaId);
    } catch (err) {
      logger.warn({ err, fichaId }, "[ficha.updateFichaStatus] fecharCardSeFichasCompletas");
    }
  }

  // 9. Sync NF-e → ficha de recebimento (unificação 2026-08-27): a análise
  // do material decide o status da NF-e. Só quando a ficha nasceu vinculada
  // a uma NF-e (`nfe_id`, funil control-usina) — best-effort, mesma trava
  // dos passos 7/8: nunca desfaz a transição da ficha em caso de falha.
  if (ficha.nfe_id && (novoStatus === "validado" || novoStatus === "reprovado")) {
    const nfeStatus = novoStatus === "validado" ? "valido" : "bloqueado";
    const sync = await updateNfeStatus(ficha.nfe_id as string, obraId, nfeStatus);
    if (!sync.ok) {
      logger.warn({ err: sync.error, fichaId, nfeId: ficha.nfe_id }, "[ficha.updateFichaStatus] updateNfeStatus");
    }
  }

  // 10. Ensaio de densidade máxima que passou a valer, ou deixou de valer: as fichas abertas que o usam acompanham.
  if (ficha.fe_code === "FE34" && (novoStatus === "validado" || statusAtual === "validado")) {
    try {
      const r = await recalcularFichasDaGmm({ id: fichaId, tracoId: (ficha.projeto_dosagem_id as string | null) ?? null }, obraId);
      if (r.falhas > 0) logger.warn({ fichaId, ...r }, "[ficha.updateFichaStatus] densidade máxima: fichas não atualizadas");
    } catch (err) {
      logger.warn({ err, fichaId }, "[ficha.updateFichaStatus] recalcularFichasDaGmm");
    }
  }

  return { id: fichaId, status: novoStatus, loteId: (ficha.lote_usinagem_id as string | null) ?? null };
}

// ----------------------------------------------------------------------------
// ASSINATURA DO LAUDO — assinarFicha (0259)
// ----------------------------------------------------------------------------

/**
 * Assina o laudo da ficha em ensaio. Antes de assinar grava o cálculo com os limites de agora: é ele que a validação vai
 * conferir contra o que foi assinado. Quem pode assinar é decidido no banco (`assinar_ficha`).
 */
export async function assinarFicha(fichaId: string, obraId: string, versao: number): Promise<{ error?: string }> {
  const supabase = await createServerClient();
  const { data: ficha, error } = await supabase
    .from("ficha_en_saio")
    .select("id, status, versao, fe_code, variante, atributos, projeto_dosagem_id, resultado_bruto")
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();
  if (error || !ficha) {
    if (error) logger.warn({ err: error }, "[ficha.assinarFicha]");
    return { error: "Ficha não encontrada nesta obra ou acesso negado." };
  }
  if (ficha.versao !== versao) return { error: recusaDaAssinatura({ code: "40001" }) };
  if (ficha.status !== "em_ensaio") return { error: "A ficha só se assina quando está Em ensaio." };

  const calculo = await calculoParaGravar({
    feCode: String(ficha.fe_code ?? ""),
    variante: (ficha.variante as string | null) ?? null,
    obraId,
    projetoDosagemId: (ficha.projeto_dosagem_id as string | null) ?? null,
    atributos: (ficha.atributos as Record<string, unknown> | null) ?? {},
    resultadoBruto: (ficha.resultado_bruto as Record<string, unknown> | null) ?? {},
    manterGmm: false,
  });
  const spec = getSpec(String(ficha.fe_code ?? ""), (ficha.variante as string | null) ?? undefined);
  const vazios = spec
    ? camposObrigatoriosVazios(spec, calculo.resultado_bruto ?? (ficha.resultado_bruto as Record<string, unknown> | null) ?? {})
    : [];
  if (vazios.length > 0) return { error: mensagemCompletude(spec!, vazios, MAX_CAMPOS_NA_MENSAGEM) };

  // A densidade máxima pode regravar os dados, e a versão sobe: assina-se a versão que ficou gravada.
  let versaoGravada = versao;
  if (Object.keys(calculo).length > 0) {
    const { data: gravada, error: erroCalculo } = await supabase
      .from("ficha_en_saio")
      .update(calculo)
      .eq("id", fichaId)
      .eq("obra_id", obraId)
      .eq("status", "em_ensaio")
      .eq("versao", versao)
      .select("versao")
      .maybeSingle();
    if (erroCalculo) {
      logger.warn({ err: erroCalculo }, "[ficha.assinarFicha] cálculo");
      return { error: mensagemErroBanco(erroCalculo, MSG_ERRO) };
    }
    if (!gravada) return { error: recusaDaAssinatura({ code: "40001" }) };
    versaoGravada = gravada.versao as number;
  }

  const { error: recusa } = await supabase.rpc("assinar_ficha", { p_ficha: fichaId, p_versao: versaoGravada });
  if (recusa) {
    logger.warn({ err: recusa }, "[ficha.assinarFicha] assinar_ficha");
    return { error: recusaDaAssinatura(recusa) };
  }
  return {};
}

// ----------------------------------------------------------------------------
// UPDATE BODY — updateFichaBody (atributos + resultado_bruto)
// ----------------------------------------------------------------------------

/**
 * Atualiza o body jsonb de uma ficha (auto-save ou save manual).
 *
 * Salva `atributos` e `resultado_bruto`. O `resultado_calc` é computado
 * client-side (a grade chama `calcular(spec, valores)` antes do
 * submit) e enviado junto para persistir o snapshot.
 *
 * RLS: a policy `ficha_write` (0017) exige que status não seja terminal
 * (validado/reprovado/repetido) OU que user seja validador. Em rascunho/
 * em_coleta/em_ensaio qualquer membro obra pode editar.
 *
 * Retorna `{ id, versao }` em sucesso ou `{ error }` em falha.
 */
export async function updateFichaBody(
  fichaId: string,
  obraId: string,
  body: {
    atributos?: Record<string, unknown>;
    resultado_bruto?: Record<string, unknown>;
    resultado_calc?: Record<string, unknown>;
    inconsistencias?: Array<{
      campo: string;
      severidade: string;
      mensagem: string;
    }>;
    /** T-227 C29: `lim_*` usados no cálculo; `{}` = sem limites, null = ficha anterior. */
    limites_aplicados?: Record<string, number>;
  },
  versaoEsperada?: number
): Promise<{ id?: string; versao?: number; error?: string; conflito?: true; /** Lote da ficha (o cálculo muda a média dele). */ loteId?: string | null }> {
  const supabase = await createServerClient();
  const user = await requireUser();

  const patch: Record<string, unknown> = {};
  if (body.atributos !== undefined) patch.atributos = body.atributos;
  if (body.resultado_bruto !== undefined)
    patch.resultado_bruto = body.resultado_bruto;
  if (body.resultado_calc !== undefined)
    patch.resultado_calc = body.resultado_calc;
  if (body.inconsistencias !== undefined)
    patch.inconsistencias = body.inconsistencias;
  if (body.limites_aplicados !== undefined)
    patch.limites_aplicados = body.limites_aplicados;
  patch.atualizado_por = user.id;

  // T-196: o estado terminal é decidido pelo BANCO (o `status` que o cliente
  // manda pode estar velho) e, quando o cliente informa a versão em que
  // baseou a edição, o UPDATE só casa se ninguém gravou no meio — sem isso
  // o último a salvar apagava em silêncio o que o outro digitou.
  let query = supabase
    .from("ficha_en_saio")
    .update(patch)
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .not("status", "in", `(${FICHA_STATUS_TERMINAIS.join(",")})`);
  if (versaoEsperada !== undefined) query = query.eq("versao", versaoEsperada);

  const { data, error } = await query.select("id, versao, lote_usinagem_id").maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[ficha.updateFichaBody]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  if (!data) return motivoDoBodyNaoGravado(supabase, fichaId, obraId);

  return {
    id: data.id as string,
    versao: data.versao as number,
    loteId: (data.lote_usinagem_id as string | null | undefined) ?? null,
  };
}

/** O UPDATE do body não casou nenhuma linha: descobre por quê (T-196). */
async function motivoDoBodyNaoGravado(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  fichaId: string,
  obraId: string
): Promise<{ error: string; conflito?: true }> {
  const { data: atual } = await supabase
    .from("ficha_en_saio")
    .select("status, versao")
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();

  if (!atual) return { error: "Ficha não encontrada nesta obra ou acesso negado." };
  if (isFichaStatusTerminal(String(atual.status))) {
    return {
      conflito: true,
      error: "Esta ficha foi finalizada e está somente para leitura. Recarregue a página.",
    };
  }
  return {
    conflito: true,
    error:
      "Esta ficha foi alterada por outra pessoa enquanto você editava. Recarregue a página para ver a versão atual; o que você digitou depois disso não foi salvo.",
  };
}

// ----------------------------------------------------------------------------
// Helpers internos
// ----------------------------------------------------------------------------

/**
 * Resolve tenant_id do user via app_user (single-tenant por user).
 * Retorna null se não encontrar (RLS bloquearia inserts subsequentes).
 */

// ----------------------------------------------------------------------------
// NC automática (funil Control S3) — helpers puros, testáveis sem DB.
// ----------------------------------------------------------------------------

export interface NcFichaContexto {
  fe_code: string;
  unique_id: string | null;
  /** T-92: código de exibição sequencial "PCS-000042" — preferido nos textos. */
  codigo_exibicao: string | null;
  rodovia: string | null;
  estaca_km: string;
  contrato: string;
}

export function buildNcTitulo(ficha: NcFichaContexto, validadaNaoConforme = false): string {
  const motivo = validadaNaoConforme ? "validada com resultado Não conforme" : "reprovada";
  return `NC — ${ficha.codigo_exibicao ?? ficha.unique_id ?? ficha.fe_code} ${motivo}`;
}

export function buildNcDescricao(
  ficha: NcFichaContexto,
  feTitulo: string,
  justificativa?: string
): string {
  return [
    `Ficha ${ficha.codigo_exibicao ?? ficha.unique_id ?? ficha.fe_code} (${feTitulo}).`,
    ficha.rodovia ? `Rodovia ${ficha.rodovia}, ${ficha.estaca_km}.` : `${ficha.estaca_km}.`,
    `Contrato ${ficha.contrato}.`,
    justificativa ? `Motivo: ${justificativa.trim()}` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Traduz mensagens comuns do Postgres para pt-BR amigável ao usuário. */
const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado: você não tem permissão nesta ficha ou obra. Ficha finalizada só muda com o gestor da obra ou o administrador.",
  duplicado: "Já existe uma ficha com este identificador único.",
  referencia: "Referência inválida (ensaio, lote, projeto de dosagem ou obra não existe).",
  checagem: "Valor inválido para status, parecer, fe_code ou familia.",
  padrao: "Falha ao salvar ficha.",
};

// ---------------------------------------------------------------------------
// QR de equipamento (0045) — equipamentos vinculados à ficha.
// ---------------------------------------------------------------------------

export interface FichaEquipamentoRow {
  equipamento_id: string;
  codigo: string;
  descricao: string;
  marca: string | null;
  data_validade: string | null;
}

/** Equipamentos vinculados à ficha (vínculo criado na abertura via QR ou
 *  seleção). RLS filtra por tenant. */
export async function listEquipamentosDaFicha(
  fichaId: string
): Promise<FichaEquipamentoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_equipamento")
    .select("equipamento_id, equipamento(codigo, descricao, marca, data_validade)")
    .eq("ficha_id", fichaId);

  if (error) {
    logger.warn({ err: error }, "[ficha.listEquipamentosDaFicha]");
    return [];
  }
  return ((data ?? []) as unknown as Array<{
    equipamento_id: string;
    equipamento: { codigo: string; descricao: string; marca: string | null; data_validade: string | null } | null;
  }>)
    .filter((r) => r.equipamento)
    .map((r) => ({
      equipamento_id: r.equipamento_id,
      codigo: r.equipamento!.codigo,
      descricao: r.equipamento!.descricao,
      marca: r.equipamento!.marca,
      data_validade: r.equipamento!.data_validade,
    }));
}

/** Desconstrói o join 1:1 `nfe:nota_fiscal(numero)` do PostgREST (objeto ou
 *  array de 1, dependendo da versão) — mesmo padrão de `normalizeListRow`
 *  em lib/nfe/queries.ts. */
function extractNfeNumero(raw: unknown): string | null {
  const nfe = raw as { numero: string } | { numero: string }[] | null;
  if (!nfe) return null;
  return Array.isArray(nfe) ? nfe[0]?.numero ?? null : nfe.numero ?? null;
}
