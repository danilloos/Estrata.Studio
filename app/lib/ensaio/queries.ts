import { logger } from "@/lib/logger";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { requireUser } from "@/lib/auth";
import { filtroLotesDaObra } from "@/lib/lote/escopo";
import {
  isEnsaioEtapa,
  isEnsaioFamilia,
  isEnsaioParecer,
  isEnsaioRefTipo,
  type EnsaioEtapa,
  type EnsaioFamilia,
  type EnsaioParecer,
  type EnsaioRefTipo,
} from "./status";
import type {
  EnsaioDetalhe,
  EnsaioInsertPayload,
  EnsaioListRow,
  EnsaioSelectOption,
} from "./schema";
import { LISTAGEM_PAGE_SIZE, rangeForPage } from "@/lib/domain/pagination";

import { formatPercentVariavel } from "@/lib/domain/format";
/**
 * Queries server-only para Ensaio (T-22 foundation / T-O0).
 *
 * Todas exigem `requireUser` + `requireActiveObra` no caller (layout já
 * garantiu para rotas `(operacao)`). RLS filtra por tenant+obra
 * automaticamente (policies `ensaio_select`/`ensaio_write` — migration 0006 +
 * retrofit 0011). `obra_id` reforça o escopo ativo do cookie.
 *
 * Não há JOIN com outras entidades na listagem (ref_id é FK lógica
 * polimórfica — PostgREST não faz FK lógica). A UI resolve `ref_label` direto
 * (já vem do INSERT; o caller da criação é responsável por preenchê-lo).
 */

// ----------------------------------------------------------------------------
// Listagem
// ----------------------------------------------------------------------------

export interface ListEnsaiosFilters {
  etapa?: EnsaioEtapa;
  familia?: EnsaioFamilia;
  parecer?: EnsaioParecer;
  page?: number;
}

export interface ListEnsaiosResult {
  rows: EnsaioListRow[];
  total: number;
}

/**
 * Lista ensaios da obra ativa, ordenados por data DESC.
 *
 * Filtros opcionais:
 *   - `etapa`    — filtra por etapa (usinagem/aplicacao/laboratorio).
 *   - `familia`  — filtra por familia (5 valores).
 *   - `parecer`  — filtra por parecer (4 valores).
 *
 * T-64: `page` é opt-in — só pagina (`.range()`, page size 50) quando o
 * caller passa explicitamente (tela `/ensaios`). Sem `page`, busca tudo
 * (comportamento anterior); `lib/pendencia/queries.ts` precisa do dataset
 * completo para `computeAmarracoes()` (cruza lote↔ensaio por obra inteira).
 *
 * Retorna `{rows:[], total:0}` em caso de erro — nunca lança para o cliente.
 */
export async function listEnsaios(
  obraId: string,
  filters?: ListEnsaiosFilters
): Promise<ListEnsaiosResult> {
  const supabase = await createServerClient();

  let query = supabase
    .from("ensaio")
    .select(
      `
      id, data, familia, etapa,
      ref_tipo, ref_id, ref_label,
      tipo, norma, resultado, parecer,
      responsavel, laboratorio, criado_em
      `,
      { count: "exact" }
    )
    .eq("obra_id", obraId);

  if (filters?.etapa) {
    query = query.eq("etapa", filters.etapa);
  }
  if (filters?.familia) {
    query = query.eq("familia", filters.familia);
  }
  if (filters?.parecer) {
    query = query.eq("parecer", filters.parecer);
  }

  query = query.order("data", { ascending: false }).order("criado_em", { ascending: false });

  if (filters?.page !== undefined) {
    const { from, to } = rangeForPage(filters.page, LISTAGEM_PAGE_SIZE);
    query = query.range(from, to);
  }

  const { data, error, count } = await query;

  if (error) {
    logger.warn({ err: error }, "[ensaio.listEnsaios]");
    return { rows: [], total: 0 };
  }

  return { rows: (data ?? []).map((row) => normalizeListRow(row)), total: count ?? 0 };
}

// ----------------------------------------------------------------------------
// Detalhe
// ----------------------------------------------------------------------------

/**
 * Busca um ensaio por id com JOIN em app_user (resolução de criado_por_nome).
 *
 * RLS filtra por tenant+obra: se o id não existe OU não é acessível pelo
 * usuário (outro tenant/obra), retorna `null`. O caller (server page) deve
 * chamar `notFound()` do Next nesse caso — 404 real.
 *
 * `obraId` reforça o escopo ativo (cookie). Em teoria redundante com RLS,
 * mas evita edge cases de cookie de obra ficar inconsistente com JWT
 * (mesma decisão que `getLoteById` / `getNfeById`).
 *
 * Espelha o padrão T-12/T-16/T-20: `.maybeSingle()` retorna null em vez de
 * erro para id inexistente/inacessível.
 */
export async function getEnsaioById(
  id: string,
  obraId: string
): Promise<EnsaioDetalhe | null> {
  const supabase = await createServerClient();

  // 2 queries: ensaio + criado_por_nome (app_user). PostgREST não faz JOIN
  // reverso para auth.users facilmente; para um único registro, 1 query
  // extra é aceitável (mesmo padrão de listLevantamentosByPilha T-20).
  const { data, error } = await supabase
    .from("ensaio")
    .select(
      `
      id, data, familia, etapa,
      ref_tipo, ref_id, ref_label,
      tipo, norma, resultado, parecer,
      responsavel, laboratorio,
      criado_por, criado_em, atualizado_em
      `
    )
    .eq("id", id)
    .eq("obra_id", obraId)
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[ensaio.getEnsaioById]");
    return null;
  }
  if (!data) return null;

  // Resolve nome do criador via app_user (1 query adicional, aceitável no detalhe).
  let criadoPorNome: string | null = null;
  if (data.criado_por) {
    const { data: appUser } = await supabase
      .from("app_user")
      .select("nome")
      .eq("id", data.criado_por)
      .maybeSingle();
    criadoPorNome = appUser?.nome ?? null;
  }

  return normalizeDetalheRow(data, criadoPorNome);
}

// ----------------------------------------------------------------------------
// Insert
// ----------------------------------------------------------------------------

/**
 * Insert de ensaio com tenant_id do JWT + criado_por do auth.uid().
 * A RLS policy `ensaio_write` (migration 0006 + retrofit 0011) valida que o
 * tenant_id enviado bate com `current_tenant_id()`.
 *
 * Não valida `ref_id` aponta para entidade existente — ref_id é FK lógica
 * (não física). Validação de existência fica no caller (server action T-23)
 * se necessário (ex.: ref_tipo='lote' deve apontar para lote acessível).
 *
 * Retorna `{ id }` em sucesso ou `{ error }` em falha.
 */
export async function createEnsaio(
  payload: EnsaioInsertPayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();

  // Lê tenant_id do JWT via app_user (single-tenant por user).
  const { data: appUser, error: uErr } = await supabase
    .from("app_user")
    .select("tenant_id")
    .eq("id", user.id)
    .maybeSingle();

  if (uErr || !appUser?.tenant_id) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("ensaio")
    .insert({
      tenant_id: appUser.tenant_id,
      obra_id: payload.obra_id,
      familia: payload.familia,
      etapa: payload.etapa,
      ref_tipo: payload.ref_tipo,
      ref_id: payload.ref_id,
      ref_label: payload.ref_label,
      tipo: payload.tipo,
      norma: payload.norma,
      resultado: payload.resultado,
      parecer: payload.parecer,
      responsavel: payload.responsavel,
      laboratorio: payload.laboratorio,
      data: payload.data,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[ensaio.createEnsaio]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }

  return { id: data.id };
}

// ----------------------------------------------------------------------------
// Options para <select> (referências no form T-23)
// ----------------------------------------------------------------------------

/**
 * Lista lotes de usinagem da obra ativa para o `<select>` de referência
 * (etapa=usinagem, ref_tipo='lote').
 *
 * Espelha `listNfsForLoteSelect` (lib/lote/queries.ts): SelectOption minimal.
 * Filtra por status !== 'rascunho' (lote em rascunho ainda não é produção
 * confirmada; não faz sentido ensaiar lote não-usinado).
 */
export async function listLotesForEnsaioSelect(
  obraId: string
): Promise<EnsaioSelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lote_usinagem")
    .select("id, ticket, data_usinagem")
    // T-250 fatia 4a: lote antigo da obra + lote novo das usinas que atendem a obra.
    .or(await filtroLotesDaObra(supabase, obraId))
    .neq("status", "rascunho")
    .order("data_usinagem", { ascending: false })
    .order("ticket", { ascending: false })
    .limit(100);

  if (error) {
    logger.warn({ err: error }, "[ensaio.listLotesForEnsaioSelect]");
    return [];
  }

  return (data ?? []).map((l) => ({
    id: l.id,
    nome: `${l.ticket} (${l.data_usinagem})`,
    codigo: l.ticket,
  }));
}

/**
 * Lista projetos de dosagem ativos da concessão pai para o `<select>` de
 * referência (ref_tipo='projeto_dosagem'). Catálogo de dosagem é por
 * concessão (T-O0 manteve projeto_dosagem com project_id), então recebe
 * `projetoId`, não `obraId`.
 */
export async function listProjetosDosagemForEnsaioSelect(
  projetoId: string
): Promise<EnsaioSelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("projeto_dosagem")
    .select("id, numero, tipo_ligante, teor_ligante_alvo")
    .eq("project_id", projetoId)
    .eq("ativo", true)
    .order("numero", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[ensaio.listProjetosDosagemForEnsaioSelect]");
    return [];
  }

  return (data ?? []).map((p) => ({
    id: p.id,
    nome: `${p.numero} · ${p.tipo_ligante} (${formatPercentVariavel(p.teor_ligante_alvo)})`,
    codigo: p.numero,
  }));
}

// ----------------------------------------------------------------------------
// Helpers internos
// ----------------------------------------------------------------------------

/**
 * Normaliza a row da listagem para `EnsaioListRow`. Desempacota `resultado`
 * jsonb em `resultado_valor`/`resultado_unidade` para exibição direta na
 * DataTable (sem reparse no cliente).
 *
 * Defesa: se `resultado` vier malformado (ex.: insert via SQL direto sem
 * passar pelo schema zod), `resultado_valor` cai em null em vez de quebrar.
 */
export function normalizeListRow(row: unknown): EnsaioListRow {
  const r = row as Record<string, unknown>;
  const resultado = (r.resultado as Record<string, unknown> | null) ?? null;
  const etapa = isEnsaioEtapa(r.etapa as string)
    ? (r.etapa as EnsaioEtapa)
    : "usinagem";
  const familia = isEnsaioFamilia(r.familia as string)
    ? (r.familia as EnsaioFamilia)
    : "geral";
  const refTipo = isEnsaioRefTipo(r.ref_tipo as string)
    ? (r.ref_tipo as EnsaioRefTipo)
    : "rodovia_km";
  const parecerRaw = r.parecer as string | null;
  const parecer =
    parecerRaw && isEnsaioParecer(parecerRaw)
      ? (parecerRaw as EnsaioParecer)
      : null;

  return {
    id: r.id as string,
    data: r.data as string,
    familia,
    etapa,
    ref_tipo: refTipo,
    ref_id: (r.ref_id as string | null) ?? null,
    ref_label: (r.ref_label as string | null) ?? null,
    tipo: r.tipo as string,
    norma: (r.norma as string | null) ?? null,
    resultado_valor:
      resultado?.valor !== undefined && resultado?.valor !== null
        ? (resultado.valor as number | string)
        : null,
    resultado_unidade: (resultado?.unidade as string | null) ?? null,
    parecer,
    responsavel: (r.responsavel as string | null) ?? null,
    laboratorio: (r.laboratorio as string | null) ?? null,
    criado_em: r.criado_em as string,
  };
}

/**
 * Normaliza a row do detalhe — mesmas regras do `normalizeListRow` + campos
 * extras (resultado_metadata completo, criado_por, criado_por_nome,
 * atualizado_em).
 */
function normalizeDetalheRow(
  row: unknown,
  criadoPorNome: string | null
): EnsaioDetalhe {
  const base = normalizeListRow(row);
  const r = row as Record<string, unknown>;
  const resultado = (r.resultado as Record<string, unknown> | null) ?? null;

  return {
    ...base,
    resultado_metadata:
      resultado?.metadata &&
      typeof resultado.metadata === "object" &&
      !Array.isArray(resultado.metadata)
        ? (resultado.metadata as Record<string, unknown>)
        : null,
    criado_por: (r.criado_por as string | null) ?? null,
    criado_por_nome: criadoPorNome,
    atualizado_em: (r.atualizado_em as string | null) ?? null,
  };
}

// ----------------------------------------------------------------------------
// Ensaios por lote (T-32 — alimenta calculaFP e checklist de usinagem)
// ----------------------------------------------------------------------------

/**
 * Lista ensaios vinculados a um lote específico via `ref_tipo='lote'` +
 * `ref_id=loteId`. RLS filtra por obra automaticamente.
 *
 * `ref_id` é FK lógica polimórfica (sem constraint física) — PostgREST não
 * faz JOIN por FK lógica, então filtramos por `ref_tipo`+`ref_id` igual às
 * queries de pendência (T-24.B `computeAmarracoes`).
 *
 * @param obraId  Obra ativa (cookie) — RLS scope.
 * @param loteId  UUID do lote-usinagem.
 * @param tipo    Filtro opcional por `ensaio.tipo` (case-sensitive no DB,
 *                mas match consumers usam case-insensitive).
 *
 * **T-32 (2026-08-09).**
 */
export async function listEnsaiosByLote(
  obraId: string,
  loteId: string,
  tipo?: string
): Promise<EnsaioListRow[]> {
  const supabase = await createServerClient();

  let query = supabase
    .from("ensaio")
    .select(
      `
      id, data, familia, etapa,
      ref_tipo, ref_id, ref_label,
      tipo, norma, resultado, parecer,
      responsavel, laboratorio, criado_em
      `
    )
    .eq("obra_id", obraId)
    .eq("ref_tipo", "lote")
    .eq("ref_id", loteId)
    .order("data", { ascending: false })
    .order("criado_em", { ascending: false });

  if (tipo) {
    query = query.eq("tipo", tipo);
  }

  const { data, error } = await query;

  if (error) {
    logger.warn({ err: error }, "[ensaio.listEnsaiosByLote]");
    return [];
  }

  return (data ?? []).map((row) => normalizeListRow(row));
}

/** Traduz mensagens comuns do Postgres para pt-BR amigável ao usuário. */
const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado: você não tem permissão nesta obra.",
  referencia: "Referência inválida (obra ou ref_id não existe).",
  checagem: "Valor inválido para etapa, familia, ref_tipo ou parecer.",
  padrao: "Falha ao salvar ensaio.",
};

