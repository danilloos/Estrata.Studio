import { logger } from "@/lib/logger";
import { classificarErroBanco, mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { fetchTrechoMap } from "@/lib/trecho/queries";
import { LISTAGEM_PAGE_SIZE, rangeForPage } from "@/lib/domain/pagination";
import { isTipoEnsaioCampo, type TipoEnsaioCampo } from "./status";
import type {
  AplicacaoSelectOption,
  CorpoProvaInsertPayload,
  CorpoProvaRow,
  EnsaioCampoDetalhe,
  EnsaioCampoInsertPayload,
  EnsaioCampoListRow,
  TrechoJoinRow,
} from "./schema";
import { META_GC_PERCENT_DEFAULT } from "./regras";

/**
 * Queries server-only para ensaio de campo (T-30).
 *
 * Todas exigem `requireUser` + `requireActiveObra` no caller (layout já
 * garantiu para rotas `(operacao)`). RLS filtra por tenant+obra
 * automaticamente (policies `ensaio_campo_select`/`ensaio_campo_write` +
 * `corpo_prova_select`/`corpo_prova_write` — migration 0021).
 *
 * Padrão (espelha lib/trecho/aplicacao/queries.ts + lib/ensaio/queries.ts):
 *   - listagem: 2-query client-side join (ensaio_campo → fetchTrechoMap + agregação CPs)
 *   - detalhe: maybeSingle + 2ª query para CPs
 *   - insert: 3 inserts sequenciais (trecho → ensaio_campo → batch corpo_prova)
 *   - helpers privados: resolveTenantId, translatePgError (fetchTrechoMap vem de lib/trecho/queries)
 */

// ----------------------------------------------------------------------------
// Helpers privados (espelham lib/trecho/aplicacao/queries.ts — não exportados lá)
// ----------------------------------------------------------------------------

/**
 * Resolve tenant_id do user via app_user (single-tenant por user).
 * Retorna null se não encontrar (RLS bloquearia inserts subsequentes).
 */

/** Traduz mensagens comuns do Postgres para pt-BR amigável ao usuário. */
const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado: você não tem permissão nesta obra.",
  referencia: "Referência inválida (obra, trecho ou aplicação não existe).",
  checagem: "Valor inválido para tipo de ensaio.",
  padrao: "Falha ao salvar ensaio de campo.",
};

function translatePgError(err: ErroBancoEntrada | null | undefined): string {
  // Sem SQLSTATE próprio: só a coluna citada na mensagem identifica o caso.
  if (classificarErroBanco(err ?? {}) === "outro" && /km_final|km_inicial/i.test(err?.message ?? "")) {
    return "KM final deve ser maior ou igual ao KM inicial.";
  }
  return mensagemErroBanco(err, MSG_ERRO);
}

// ----------------------------------------------------------------------------
// Listagem
// ----------------------------------------------------------------------------

interface RawEnsaioCampoRow {
  id: string;
  data_ensaio: string;
  tipo_ensaio: string;
  trecho_id: string;
  aplicacao_id: string | null;
  responsavel: string | null;
  laboratorio: string | null;
  observacao: string | null;
}

interface RawCpAggregate {
  ensaio_campo_id: string;
  cp_count: number;
  conforme_count: number;
  reprovado_count: number;
  sem_dado_count: number;
}

/**
 * Lista ensaios de campo da obra ativa, ordenados por data DESC.
 *
 * Padrão 2-query client-side join (espelha listAplicacoes em lib/trecho):
 *   1. Query ensaio_campo (filtrado por obra)
 *   2. Query corpo_prova agregado por ensaio_campo_id (cp_count + conformidade)
 *   3. fetchTrechoMap para atributos do trecho
 *   4. Join client-side + agregação de conformidade
 *
 * Retorna [] em caso de erro — nunca lança para o cliente.
 */
export async function listEnsaiosCampo(
  obraId: string,
  params: { page?: number; tipo?: TipoEnsaioCampo } = {}
): Promise<{ rows: EnsaioCampoListRow[]; total: number }> {
  const supabase = await createServerClient();

  // T-49: paginação server-side (padrão `listLotes`). `ensaio_campo` é
  // transacional — 1 linha por ensaio extraído em pista. As duas queries de
  // hidratação abaixo (corpos de prova e trechos) pegam carona: partem dos
  // ids da página, então os `.in(...)` deixam de varrer a obra inteira.
  let query = supabase
    .from("ensaio_campo")
    .select(
      "id, data_ensaio, tipo_ensaio, trecho_id, aplicacao_id, responsavel, laboratorio, observacao",
      { count: "exact" }
    )
    .eq("obra_id", obraId)
    .is("excluido_em", null);

  // T-49: filtro de tipo saiu do client. Com a página recortada no servidor,
  // filtrar depois esconderia linha e faria o `count` mentir sobre quantos
  // registros existem sob o filtro.
  if (params.tipo) {
    query = query.eq("tipo_ensaio", params.tipo);
  }

  query = query
    .order("data_ensaio", { ascending: false })
    .order("criado_em", { ascending: false });

  if (params.page !== undefined) {
    const { from, to } = rangeForPage(params.page, LISTAGEM_PAGE_SIZE);
    query = query.range(from, to);
  }

  const { data: rawRows, error, count } = await query;

  if (error) {
    logger.warn({ err: error }, "[ensaio_campo.listEnsaiosCampo]");
    return { rows: [], total: 0 };
  }
  if (!rawRows || rawRows.length === 0) return { rows: [], total: count ?? 0 };

  const rows = rawRows as unknown as RawEnsaioCampoRow[];

  // Query agregada de CPs por ensaio_campo_id:
  const ensaioIds = rows.map((r) => r.id);
  const { data: cpRows } = await supabase
    .from("corpo_prova")
    .select("ensaio_campo_id, conforme")
    .in("ensaio_campo_id", ensaioIds)
    .is("excluido_em", null);

  const cpMap = new Map<string, RawCpAggregate>();
  for (const cp of (cpRows ?? []) as unknown as {
    ensaio_campo_id: string;
    conforme: boolean | null;
  }[]) {
    const agg =
      cpMap.get(cp.ensaio_campo_id) ??
      ({
        ensaio_campo_id: cp.ensaio_campo_id,
        cp_count: 0,
        conforme_count: 0,
        reprovado_count: 0,
        sem_dado_count: 0,
      } as RawCpAggregate);
    agg.cp_count += 1;
    if (cp.conforme === null) agg.sem_dado_count += 1;
    else if (cp.conforme) agg.conforme_count += 1;
    else agg.reprovado_count += 1;
    cpMap.set(cp.ensaio_campo_id, agg);
  }

  // Join trecho:
  const trechoIds = [...new Set(rows.map((r) => r.trecho_id))];
  const trechoMap = await fetchTrechoMap(trechoIds);

  const mapped = rows.map((r): EnsaioCampoListRow => {
    const trecho = trechoMap.get(r.trecho_id);
    const agg = cpMap.get(r.id);
    const cpCount = agg?.cp_count ?? 0;
    let conformidade: EnsaioCampoListRow["conformidade"] = "sem_dado";
    if (agg && agg.cp_count > 0) {
      if (agg.reprovado_count > 0) conformidade = "reprovado";
      else if (agg.conforme_count > 0) conformidade = "conforme";
      else conformidade = "sem_dado";
    }
    return {
      id: r.id,
      data_ensaio: r.data_ensaio,
      tipo_ensaio: r.tipo_ensaio as TipoEnsaioCampo,
      trecho_rodovia: trecho?.rodovia ?? "—",
      trecho_km_inicial: trecho?.km_inicial ?? 0,
      trecho_km_final: trecho?.km_final ?? 0,
      aplicacao_id: r.aplicacao_id,
      responsavel: r.responsavel,
      laboratorio: r.laboratorio,
      observacao: r.observacao,
      cp_count: cpCount,
      conformidade,
    };
  });

  return { rows: mapped, total: count ?? mapped.length };
}

// ----------------------------------------------------------------------------
// Detalhe
// ----------------------------------------------------------------------------

/**
 * Busca um ensaio de campo por id com trecho + corpos de prova.
 *
 * RLS filtra por tenant+obra: se o id não existe OU não é acessível, retorna
 * `null`. O caller (server page) deve chamar `notFound()` do Next nesse caso.
 */
export async function getEnsaioCampoById(
  id: string,
  obraId: string
): Promise<EnsaioCampoDetalhe | null> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("ensaio_campo")
    .select(
      "id, data_ensaio, tipo_ensaio, trecho_id, aplicacao_id, responsavel, laboratorio, observacao, criado_por, criado_em, atualizado_em"
    )
    .eq("id", id)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[ensaio_campo.getEnsaioCampoById]");
    return null;
  }
  if (!data) return null;

  const row = data as {
    id: string;
    data_ensaio: string;
    tipo_ensaio: string;
    trecho_id: string;
    aplicacao_id: string | null;
    responsavel: string | null;
    laboratorio: string | null;
    observacao: string | null;
    criado_por: string | null;
    criado_em: string;
    atualizado_em: string;
  };

  // Resolve trecho + criador + CPs em paralelo:
  const [trechoMap, criadoPorNome, corposProva] = await Promise.all([
    fetchTrechoMap([row.trecho_id]),
    row.criado_por
      ? supabase
          .from("app_user")
          .select("nome")
          .eq("id", row.criado_por)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    listCorposProvaByEnsaio(row.id),
  ]);

  return {
    id: row.id,
    data_ensaio: row.data_ensaio,
    tipo_ensaio: row.tipo_ensaio as TipoEnsaioCampo,
    aplicacao_id: row.aplicacao_id,
    responsavel: row.responsavel,
    laboratorio: row.laboratorio,
    observacao: row.observacao,
    criado_por_nome:
      (criadoPorNome.data as { nome?: string } | null)?.nome ?? null,
    criado_em: row.criado_em,
    atualizado_em: row.atualizado_em,
    trecho: trechoMap.get(row.trecho_id) ?? null,
    corpos_prova: corposProva,
  };
}

/**
 * Lista corpos de prova de um ensaio_campo, ordenados por cp_numero.
 */
export async function listCorposProvaByEnsaio(
  ensaioCampoId: string
): Promise<CorpoProvaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("corpo_prova")
    .select(
      "id, cp_numero, data_extracao, densidade_cp_extraido, densidade_dosagem_laboratorio, gc_percent, teor_aferido, conforme, observacao"
    )
    .eq("ensaio_campo_id", ensaioCampoId)
    .is("excluido_em", null)
    .order("cp_numero", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[ensaio_campo.listCorposProvaByEnsaio]");
    return [];
  }

  return (data ?? []).map((r) => {
    const row = r as CorpoProvaRow;
    return {
      id: row.id,
      cp_numero: row.cp_numero,
      data_extracao: row.data_extracao,
      densidade_cp_extraido:
        row.densidade_cp_extraido != null
          ? Number(row.densidade_cp_extraido)
          : null,
      densidade_dosagem_laboratorio:
        row.densidade_dosagem_laboratorio != null
          ? Number(row.densidade_dosagem_laboratorio)
          : null,
      gc_percent: row.gc_percent != null ? Number(row.gc_percent) : null,
      teor_aferido: row.teor_aferido != null ? Number(row.teor_aferido) : null,
      conforme: row.conforme,
      observacao: row.observacao,
    };
  });
}

// ----------------------------------------------------------------------------
// Insert (fluxo 3-pass: trecho → ensaio_campo → corpo_prova)
// ----------------------------------------------------------------------------

/**
 * Cria um ensaio de campo com trecho + corpos de prova.
 *
 * Fluxo 3 inserts sequenciais (espelha createAplicacao em lib/trecho):
 *   1. Insert em `trecho` → obter trecho_id
 *   2. Insert em `ensaio_campo` com trecho_id → obter ensaio_campo_id
 *   3. Insert batch em `corpo_prova` com ensaio_campo_id
 *
 * Sem transação RPC (mesma decisão de createAplicacao): se o passo 2 falhar,
 * o trecho criado no passo 1 fica órfão (não bloqueia — trechos são
 * compartilhados e podem ser reusados). Se o passo 3 falhar, o ensaio_campo
 * existe sem CPs (UI mostra "sem CPs" e usuário pode editar depois).
 *
 * `tenant_id` e `criado_por` são injetados via JWT/app_user.
 */
export async function createEnsaioCampo(
  obraId: string,
  trechoPayload: {
    rodovia: string;
    km_inicial: number;
    km_final: number;
    sentido: string;
    pista: string;
    faixa: string;
    latitude: number;
    longitude: number;
    geom: { type: "Point"; coordinates: [number, number] };
    obra_id: string;
  },
  ensaioPayload: EnsaioCampoInsertPayload,
  corposProva: CorpoProvaInsertPayload[]
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();

  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  // 1. Insert em trecho:
  const { data: trechoRow, error: trechoErr } = await supabase
    .from("trecho")
    .insert({
      tenant_id: tenantId,
      obra_id: obraId,
      rodovia: trechoPayload.rodovia,
      km_inicial: trechoPayload.km_inicial,
      km_final: trechoPayload.km_final,
      sentido: trechoPayload.sentido,
      pista: trechoPayload.pista,
      faixa: trechoPayload.faixa,
      latitude: trechoPayload.latitude,
      longitude: trechoPayload.longitude,
      geom: trechoPayload.geom,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (trechoErr || !trechoRow?.id) {
    return { error: translatePgError(trechoErr) };
  }

  // 2. Insert em ensaio_campo:
  const { data: ensaioRow, error: ensaioErr } = await supabase
    .from("ensaio_campo")
    .insert({
      tenant_id: tenantId,
      obra_id: obraId,
      trecho_id: trechoRow.id,
      aplicacao_id: ensaioPayload.aplicacao_id,
      tipo_ensaio: ensaioPayload.tipo_ensaio,
      data_ensaio: ensaioPayload.data_ensaio,
      responsavel: ensaioPayload.responsavel,
      laboratorio: ensaioPayload.laboratorio,
      observacao: ensaioPayload.observacao,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (ensaioErr || !ensaioRow?.id) {
    return { error: translatePgError(ensaioErr) };
  }

  // 3. Insert batch em corpo_prova (se houver):
  if (corposProva.length > 0) {
    const cpRows = corposProva.map((cp) => ({
      tenant_id: tenantId,
      ensaio_campo_id: ensaioRow.id,
      cp_numero: cp.cp_numero,
      data_extracao: cp.data_extracao,
      densidade_cp_extraido: cp.densidade_cp_extraido,
      densidade_dosagem_laboratorio: cp.densidade_dosagem_laboratorio,
      gc_percent: cp.gc_percent,
      teor_aferido: cp.teor_aferido,
      conforme: cp.conforme,
      observacao: cp.observacao,
      criado_por: user.id,
    }));

    const { error: cpErr } = await supabase
      .from("corpo_prova")
      .insert(cpRows);

    if (cpErr) {
      logger.warn({ err: cpErr }, "[ensaio_campo.createEnsaioCampo] corpo_prova insert falhou");
      // Ensaio foi criado — não retornar erro fatal; usuário pode editar.
    }
  }

  return { id: ensaioRow.id };
}

// ----------------------------------------------------------------------------
// Options para <select>
// ----------------------------------------------------------------------------

/**
 * Lista aplicações CBUQ da obra ativa para o `<select>` opcional de
 * aplicacao_id. Filtra por status !== 'rascunho' (aplicações em rascunho
 * ainda não são produção confirmada).
 */
export async function listAplicacoesForSelect(
  obraId: string
): Promise<AplicacaoSelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("aplicacao_cbuq")
    .select("id, data_aplicacao")
    .eq("obra_id", obraId)
    .neq("status", "rascunho")
    .is("excluido_em", null)
    .order("data_aplicacao", { ascending: false })
    .limit(100);

  if (error) {
    logger.warn({ err: error }, "[ensaio_campo.listAplicacoesForSelect]");
    return [];
  }

  return (data ?? []).map((a) => ({
    id: a.id,
    nome: `Aplicação ${a.data_aplicacao}`,
  }));
}

// ----------------------------------------------------------------------------
// Reexporta META_GC_PERCENT_DEFAULT para a UI (detalhe exibe meta no badge R5)
// ----------------------------------------------------------------------------

export { META_GC_PERCENT_DEFAULT };
