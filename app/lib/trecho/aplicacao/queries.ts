import "server-only";
import { logger } from "@/lib/logger";
import { inicioMesSeguinte } from "@/lib/domain/mes";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { listFotosPorEntidade, attachFoto } from "@/lib/anexo/queries";
import {
  isMotivoAplicacao,
  faixaOuNula,
  isTrechoPista,
  isTrechoSentido,
} from "../status";
import { mensagemErroBanco, type ErroBancoEntrada } from "@/lib/db/erro";
import type {
  AplicacaoFilters,
  AplicacaoInsertPayload,
  AplicacaoKpis,
  AplicacaoListRow,
  PeriodoOpcao,
} from "./schema";
import type { TrechoInsertPayload } from "../schema";
import {
  APLICACAO_KPIS_ZERO,
  MENSAGENS_PERIODO_APLICACAO,
  areaOuEmAberto,
  resolverPeriodoAplicacao,
} from "./schema";
import { fetchTrechoMap, translatePgError, type TrechoJoinRow } from "../_shared";

/**
 * Queries server-only de Aplicação CBUQ (T-28 + T-32 + T-66).
 *
 * Extraído de `lib/trecho/queries.ts` (1418 linhas) na fatia 1 do T-53. Os
 * outros dois sub-domínios são `../periodo/queries.ts` e
 * `../producao/queries.ts`; o que os três compartilham está em `../_shared.ts`.
 *
 * Padrão espelhado em `lib/ensaio/queries.ts` e `lib/pilha/queries.ts`:
 *   - `requireUser` para mutations (createXxx)
 *   - RLS filtra por tenant+obra automaticamente
 *   - `obra_id` reforça o escopo ativo do cookie
 *   - Retorna [] / null / {error} em falha — nunca lança para o cliente
 *
 * **createAplicacao (0199):** grava pela função `fn_sync_aplicacao_cbuq` (trecho + aplicação numa transação, idempotente
 * pelo id da aplicação), a mesma do caminho sem internet.
 */


// ----------------------------------------------------------------------------
// T-28 — Aplicações CBUQ (listagem + GeoJSON + create)
// ----------------------------------------------------------------------------

/**
 * Lista aplicações CBUQ da obra ativa com JOINs (lote, usina, trecho).
 *
 * Filtros opcionais:
 *   - `dataInicio` / `dataFim` — range ISO (YYYY-MM-DD) aplicado em `data_aplicacao`.
 *   - `usinaId`               — filtra por usina de origem.
 *   - `motivo`                — filtra por motivo (3 valores).
 *
 * Estratégia 2-query (post-Option C):
 *   1. aplicacao_cbuq + nested select (lote_usinagem!left, usina!left)
 *   2. trecho (atributos do trecho: rodovia, km, sentido, pista, faixa, lat, lng)
 *   3. Join client-side via Map<trecho_id, trecho>
 *
 * Retorna { rows: [], kpis: ZERO } em caso de erro — nunca lança.
 */
export async function listAplicacoes(
  obraId: string,
  filters: AplicacaoFilters
): Promise<{ rows: AplicacaoListRow[]; kpis: AplicacaoKpis }> {
  const supabase = await createServerClient();

  // 1. Aplicações com FKs + nested select para lote_ticket/usina_nome.
  let query = supabase
    .from("aplicacao_cbuq")
    .select(
      `
      id, data_aplicacao, motivo_aplicacao,
      espessura_mm, area_m2, quantidade_t, temperatura_c, observacao,
      lote_id, usina_id, trecho_id, criado_em,
      lote_usinagem!left ( id, ticket ),
      usina!left ( id, nome ),
      periodo:periodo_medicao!left ( id, numero, mes_referencia )
      `
    )
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .order("data_aplicacao", { ascending: false })
    .order("criado_em", { ascending: false });

  if (filters.dataInicio) {
    query = query.gte("data_aplicacao", filters.dataInicio);
  }
  if (filters.dataFim) {
    query = query.lte("data_aplicacao", filters.dataFim);
  }
  if (filters.usinaId) {
    query = query.eq("usina_id", filters.usinaId);
  }
  if (filters.motivo) {
    query = query.eq("motivo_aplicacao", filters.motivo);
  }

  const { data: aplicacoesData, error: aplicacoesErr } = await query;

  if (aplicacoesErr) {
    logger.warn({ err: aplicacoesErr }, "[trecho.listAplicacoes]");
    return { rows: [], kpis: APLICACAO_KPIS_ZERO };
  }
  if (!aplicacoesData || aplicacoesData.length === 0) {
    return { rows: [], kpis: APLICACAO_KPIS_ZERO };
  }

  // 2. Trechos (atributos de localização) em 1 query.
  const trechoIds = Array.from(
    new Set(
      aplicacoesData
        .map((a) => (a as { trecho_id: string }).trecho_id)
        .filter(Boolean)
    )
  );

  const trechoMap = await fetchTrechoMap(trechoIds);

  // 3. Join client-side + normalização.
  const rows: AplicacaoListRow[] = aplicacoesData
    .map((row) => normalizeAplicacaoRow(row, trechoMap))
    .filter((r): r is AplicacaoListRow => r !== null);

  // 4. KPIs agregados client-side (single-pass).
  const kpis = computeAplicacaoKpis(rows);

  return { rows, kpis };
}

/**
 * Retorna aplicações como GeoJSON FeatureCollection<Point> para o heat map.
 *
 * Cada feature carrega `properties` com `espessura_mm` (peso do heatmap),
 * `motivo_aplicacao`, `data_aplicacao`, `rodovia`, `km_inicial`, `km_final`
 * (para tooltip e filtragem client-side se necessário).
 *
 * Sem JOIN extra — lat/lng vêm do trecho (1 query adicional para buscar
 * atributos do trecho por trecho_id). Mesmo padrão 2-query de listAplicacoes.
 */
export async function listAplicacoesGeoJson(
  obraId: string,
  filters: AplicacaoFilters
): Promise<GeoJSON.FeatureCollection<GeoJSON.Point>> {
  const supabase = await createServerClient();

  let query = supabase
    .from("aplicacao_cbuq")
    .select(
      `
      id, data_aplicacao, motivo_aplicacao, espessura_mm, area_m2, quantidade_t,
      trecho_id, lote_usinagem!left ( ticket ),
      trecho!inner ( id, latitude, longitude, rodovia, km_inicial, km_final,
                     sentido, pista, faixa )
      `
    )
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .order("data_aplicacao", { ascending: false });

  if (filters.dataInicio) {
    query = query.gte("data_aplicacao", filters.dataInicio);
  }
  if (filters.dataFim) {
    query = query.lte("data_aplicacao", filters.dataFim);
  }
  if (filters.usinaId) {
    query = query.eq("usina_id", filters.usinaId);
  }
  if (filters.motivo) {
    query = query.eq("motivo_aplicacao", filters.motivo);
  }

  const { data, error } = await query.limit(500);

  if (error) {
    logger.warn({ err: error }, "[trecho.listAplicacoesGeoJson]");
    return { type: "FeatureCollection", features: [] };
  }
  if (!data) {
    return { type: "FeatureCollection", features: [] };
  }

  const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
  for (const row of data) {
    // PostgREST retorna nested embeds como array (convenção has-many);
    // usamos `as unknown` antes do cast p/ contornar inferência de tipo.
    const r = row as unknown as AplicacaoGeoRow;
    if (!r.trecho) continue;
    const lat = Number(r.trecho.latitude);
    const lng = Number(r.trecho.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lng, lat] },
      properties: {
        id: r.id,
        espessura_mm: Number(r.espessura_mm),
        motivo_aplicacao: r.motivo_aplicacao,
        data_aplicacao: r.data_aplicacao,
        area_m2: areaOuEmAberto(r.area_m2),
        quantidade_t: Number(r.quantidade_t),
        rodovia: r.trecho.rodovia,
        km_inicial: Number(r.trecho.km_inicial),
        km_final: Number(r.trecho.km_final),
        sentido: r.trecho.sentido,
        pista: r.trecho.pista,
        faixa: r.trecho.faixa,
        lote_ticket: r.lote_usinagem?.ticket ?? null,
      },
    });
  }

  return { type: "FeatureCollection", features };
}

/**
 * Lista lotes da obra ativa para o `<select>` de vinculação no form T-28.
 *
 * Filtra status !== 'rascunho' (lote em rascunho ainda não é produção
 * confirmada — não faz sentido aplicar lote não-usinado). Espelha
 * `ensaio.listLotesForEnsaioSelect`.
 */
export async function listLotesForAplicacaoSelect(
  obraId: string
): Promise<{ id: string; ticket: string; data_usinagem: string }[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lote_usinagem")
    .select("id, ticket, data_usinagem")
    .eq("obra_id", obraId)
    .neq("status", "rascunho")
    .order("data_usinagem", { ascending: false })
    .order("ticket", { ascending: false })
    .limit(100);

  if (error) {
    logger.warn({ err: error }, "[trecho.listLotesForAplicacaoSelect]");
    return [];
  }

  return (data ?? []).map((l) => ({
    id: l.id as string,
    ticket: l.ticket as string,
    data_usinagem: l.data_usinagem as string,
  }));
}

/**
 * T-272 F8: períodos de medição da obra para a aplicação (formulário e pré-teste do `createAplicacao`).
 * Sem `data`, traz todos; com `data`, só os do mês dela. Falha vira lista vazia (o banco continua a barreira).
 */
export async function listPeriodosParaAplicacao(
  obraId: string,
  data?: string
): Promise<PeriodoOpcao[]> {
  const supabase = await createServerClient();
  let query = supabase
    .from("periodo_medicao")
    .select("id, mes_referencia, numero, status")
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .neq("status", "cancelado");
  if (data && data.length >= 7) {
    const mes = data.slice(0, 7);
    query = query.gte("mes_referencia", `${mes}-01`).lt("mes_referencia", inicioMesSeguinte(mes));
  }
  const { data: rows, error } = await query
    .order("mes_referencia", { ascending: false })
    .order("numero", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[trecho.listPeriodosParaAplicacao]");
    return [];
  }
  return (rows ?? []).map((p) => {
    const r = p as { id: string; mes_referencia: string; numero: number | string; status: string };
    return { id: r.id, mes_referencia: r.mes_referencia, numero: Number(r.numero), status: r.status };
  });
}

/** PM001/PM002/PM003 viram a frase da classe; o resto segue o `translatePgError` do módulo. */
function traduzirErroAplicacao(err: ErroBancoEntrada | null | undefined): string {
  const frase = mensagemErroBanco(err, { ...MENSAGENS_PERIODO_APLICACAO, padrao: "" });
  return frase || translatePgError(err);
}

export const MSG_ENVIO_REPETIDO_OUTRA_OBRA =
  "Não deu para confirmar este envio. Feche o formulário, abra de novo e tente salvar mais uma vez.";

/**
 * Cria aplicação CBUQ (trecho + aplicação) pela função do banco `fn_sync_aplicacao_cbuq`: a mesma do caminho sem internet.
 * Uma transação só (sem trecho órfão) e idempotente (0199, DECISÃO-231): `envioId`, gerado no aparelho, é o id da aplicação.
 * O segundo envio do mesmo identificador devolve a MESMA aplicação, sem erro e sem linha nova. Sem `envioId` (tela antiga),
 * o servidor gera um (grava uma vez, sem proteção contra reenvio).
 *
 * `obraId` reforça o escopo ativo do cookie; RLS valida tenant+obra. Retorna `{ id }` em sucesso ou `{ error }` em falha.
 */
export async function createAplicacao(
  obraId: string,
  trechoPayload: TrechoInsertPayload,
  aplicacaoPayload: AplicacaoInsertPayload,
  envioId?: string
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  await requireUser();
  const aplicacaoId = envioId ?? crypto.randomUUID();

  // 0. T-272 F8: resolve o período do mês ANTES de criar o trecho (evita trecho órfão quando o banco ia recusar).
  const periodos = await listPeriodosParaAplicacao(obraId, aplicacaoPayload.data_aplicacao);
  const decisao = resolverPeriodoAplicacao(
    periodos,
    aplicacaoPayload.data_aplicacao,
    aplicacaoPayload.periodo_medicao_id
  );
  if ("erro" in decisao) return { error: decisao.erro };
  const periodoId = decisao.periodoId ?? aplicacaoPayload.periodo_medicao_id ?? null;

  // 1. Pacote da função do banco (o mesmo formato do caminho sem internet).
  const p_payload = {
    obra_id: obraId,
    trecho: {
      id: crypto.randomUUID(),
      rodovia: trechoPayload.rodovia,
      km_inicial: trechoPayload.km_inicial,
      km_final: trechoPayload.km_final,
      sentido: trechoPayload.sentido,
      pista: trechoPayload.pista,
      faixa: trechoPayload.faixa,
      latitude: trechoPayload.latitude,
      longitude: trechoPayload.longitude,
    },
    aplicacao: {
      id: aplicacaoId,
      lote_id: aplicacaoPayload.lote_id ?? "",
      usina_id: aplicacaoPayload.usina_id ?? "",
      periodo_medicao_id: periodoId ?? "",
      data_aplicacao: aplicacaoPayload.data_aplicacao,
      motivo_aplicacao: aplicacaoPayload.motivo_aplicacao,
      espessura_mm: aplicacaoPayload.espessura_mm,
      area_m2: aplicacaoPayload.area_m2,
      quantidade_t: aplicacaoPayload.quantidade_t,
      temperatura_c: aplicacaoPayload.temperatura_c ?? "",
      observacao: aplicacaoPayload.observacao ?? "",
    },
  };

  // 2. Grava. 23505 = outro envio do mesmo identificador ganhou a corrida (a transação do perdedor desfez tudo, trecho
  //    junto): tenta uma vez de novo, que agora cai no "já existe" e devolve a aplicação do vencedor.
  let { error } = await supabase.rpc("fn_sync_aplicacao_cbuq", { p_payload });
  if (error?.code === "23505") {
    ({ error } = await supabase.rpc("fn_sync_aplicacao_cbuq", { p_payload }));
    if (error?.code === "23505") return { error: MSG_ENVIO_REPETIDO_OUTRA_OBRA };
  }
  if (error) {
    logger.warn({ err: error }, "[trecho.createAplicacao]");
    return { error: traduzirErroAplicacao(error) };
  }
  return { id: aplicacaoId };
}

// ----------------------------------------------------------------------------
// Helpers internos — normalização (post-join)
// ----------------------------------------------------------------------------

interface AplicacaoGeoRow {
  id: string;
  data_aplicacao: string;
  motivo_aplicacao: string;
  espessura_mm: number | string;
  area_m2: number | string | null;
  quantidade_t: number | string;
  trecho_id: string;
  lote_usinagem: { ticket: string } | null;
  trecho: {
    id: string;
    latitude: number | string | null;
    longitude: number | string | null;
    rodovia: string;
    km_inicial: number | string;
    km_final: number | string;
    sentido: string;
    pista: string;
    faixa: string;
  } | null;
}

/**
 * Normaliza row do join aplicacao_cbuq + trecho (Map) para AplicacaoListRow.
 *
 * Falha (retorna null) se trecho ausente do Map (RLS bloca, ou row órfã —
 * não deveria acontecer mas defense in depth).
 */
function normalizeAplicacaoRow(
  row: unknown,
  trechoMap: Map<string, TrechoJoinRow>
): AplicacaoListRow | null {
  const r = row as Record<string, unknown>;
  const trechoId = (r.trecho_id as string | null) ?? null;
  if (!trechoId) return null;
  const trecho = trechoMap.get(trechoId);
  if (!trecho) return null;

  const motivoRaw = r.motivo_aplicacao as string;
  if (!isMotivoAplicacao(motivoRaw)) return null;

  const loteNested =
    (r.lote_usinagem as { id: string; ticket: string } | null) ?? null;
  const usinaNested = (r.usina as { id: string; nome: string } | null) ?? null;
  const periodoNested =
    (r.periodo as { id: string; numero: number | string; mes_referencia: string } | null) ?? null;

  return {
    id: r.id as string,
    data_aplicacao: r.data_aplicacao as string,
    rodovia: trecho.rodovia,
    km_inicial: trecho.km_inicial,
    km_final: trecho.km_final,
    sentido: isTrechoSentido(trecho.sentido)
      ? trecho.sentido
      : "crescente",
    pista: isTrechoPista(trecho.pista) ? trecho.pista : "principal",
    faixa: faixaOuNula(trecho.faixa),
    latitude: trecho.latitude ?? 0,
    longitude: trecho.longitude ?? 0,
    motivo_aplicacao: motivoRaw,
    espessura_mm: Number(r.espessura_mm),
    area_m2: areaOuEmAberto(r.area_m2),
    quantidade_t: Number(r.quantidade_t),
    temperatura_c:
      r.temperatura_c !== null && r.temperatura_c !== undefined
        ? Number(r.temperatura_c)
        : null,
    observacao: (r.observacao as string | null) ?? null,
    lote_id: (r.lote_id as string | null) ?? null,
    lote_ticket: loteNested?.ticket ?? null,
    usina_id: (r.usina_id as string | null) ?? null,
    usina_nome: usinaNested?.nome ?? null,
    periodo: periodoNested
      ? {
          id: periodoNested.id,
          numero: Number(periodoNested.numero),
          mes_referencia: periodoNested.mes_referencia,
        }
      : null,
    trecho_id: trechoId,
    criado_em: r.criado_em as string,
  };
}

/**
 * Normaliza row de producao_etapa (com trecho via Map).
 */
// ----------------------------------------------------------------------------
// Helpers internos — KPIs
// ----------------------------------------------------------------------------

function computeAplicacaoKpis(rows: AplicacaoListRow[]): AplicacaoKpis {
  if (rows.length === 0) return APLICACAO_KPIS_ZERO;
  let areaTotal = 0;
  let massaTotal = 0;
  let espessuraTotal = 0;
  let emAberto = 0;
  for (const r of rows) {
    // T-250 6b/6d: aplicação por descarga ainda aberta (sem área) não entra na soma de área; é contada à parte.
    if (r.area_m2 === null) emAberto += 1;
    areaTotal += r.area_m2 ?? 0;
    massaTotal += r.quantidade_t;
    espessuraTotal += r.espessura_mm;
  }
  return {
    total_aplicacoes: rows.length,
    area_total_m2: areaTotal,
    massa_total_t: massaTotal,
    espessura_media_mm: espessuraTotal / rows.length,
    aplicacoes_em_aberto: emAberto,
  };
}
// ----------------------------------------------------------------------------
// T-66 — Módulo 4 campo: detalhe da aplicação + fotos via Storage
// ----------------------------------------------------------------------------

export interface AplicacaoDetalheRow {
  id: string;
  data_aplicacao: string;
  motivo_aplicacao: string;
  espessura_mm: number;
  /** T-250 6b: nulo = aplicação aberta pela descarga ainda sem área ("em aberto"). */
  area_m2: number | null;
  quantidade_t: number;
  temperatura_c: number | null;
  observacao: string | null;
  trecho: {
    rodovia: string;
    km_inicial: number;
    km_final: number;
    sentido: string;
    pista: string;
    faixa: string | null;
  } | null;
  lote: { id: string; ticket: string } | null;
  usina: { id: string; nome: string } | null;
  criado_em: string;
  /** 0204: obra (para a permissão de reabrir), origem pela descarga, faixas, fechamento e a última reabertura. */
  obra_id: string;
  por_descarga: boolean;
  faixas: string[];
  fechada_em: string | null;
  reaberta_em: string | null;
  justificativa_reabertura: string | null;
}

/** Detalhe da aplicação (T-66) — 2-query client-side join (trecho/lote/usina). */
export async function getAplicacaoById(
  aplicacaoId: string
): Promise<AplicacaoDetalheRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("aplicacao_cbuq")
    .select(
      "id, data_aplicacao, motivo_aplicacao, espessura_mm, area_m2, quantidade_t, temperatura_c, observacao, criado_em, trecho_id, lote_id, usina_id, obra_id, por_descarga, faixas, fechada_em, reaberta_em, justificativa_reabertura"
    )
    .eq("id", aplicacaoId)
    .is("excluido_em", null)
    .maybeSingle();
  if (error || !data) {
    logger.warn({ err: error }, "[trecho.getAplicacaoById]");
    return null;
  }

  // joins client-side (RLS filtra o que o caller pode ver)
  const ids: Record<string, string | null> = {
    trecho: (data.trecho_id as string | null) ?? null,
    lote: (data.lote_id as string | null) ?? null,
    usina: (data.usina_id as string | null) ?? null,
  };
  const [trechoRow, loteRow, usinaRow] = await Promise.all([
    ids.trecho
      ? supabase
          .from("trecho")
          .select("rodovia, km_inicial, km_final, sentido, pista, faixa")
          .eq("id", ids.trecho)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    ids.lote
      ? supabase
          .from("lote_usinagem")
          .select("id, ticket")
          .eq("id", ids.lote)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    ids.usina
      ? supabase
          .from("usina")
          .select("id, nome")
          .eq("id", ids.usina)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return {
    id: data.id as string,
    data_aplicacao: data.data_aplicacao as string,
    motivo_aplicacao: data.motivo_aplicacao as string,
    espessura_mm: Number(data.espessura_mm),
    area_m2: areaOuEmAberto(data.area_m2),
    quantidade_t: Number(data.quantidade_t),
    temperatura_c:
      data.temperatura_c === null ? null : Number(data.temperatura_c),
    observacao: (data.observacao as string | null) ?? null,
    criado_em: data.criado_em as string,
    trecho: (trechoRow.data as AplicacaoDetalheRow["trecho"]) ?? null,
    lote: (loteRow.data as AplicacaoDetalheRow["lote"]) ?? null,
    usina: (usinaRow.data as AplicacaoDetalheRow["usina"]) ?? null,
    obra_id: data.obra_id as string,
    por_descarga: Boolean(data.por_descarga),
    faixas: (data.faixas as string[] | null) ?? [],
    fechada_em: (data.fechada_em as string | null) ?? null,
    reaberta_em: (data.reaberta_em as string | null) ?? null,
    justificativa_reabertura: (data.justificativa_reabertura as string | null) ?? null,
  };
}

export interface AplicacaoFotoRow {
  id: string;
  storage_key: string;
  nome_arquivo: string | null;
  criado_em: string;
  url: string;
}

/** Lista fotos (anexos) da aplicação com signed URLs (bucket privado). */
export async function listAplicacaoFotos(
  aplicacaoId: string
): Promise<AplicacaoFotoRow[]> {
  return listFotosPorEntidade("aplicacao", aplicacaoId);
}

function translateStorageErrorCampo(message: string): string {
  if (/already exists/i.test(message)) {
    return "Já existe uma foto com este nome para esta aplicação.";
  }
  if (/policy/i.test(message)) {
    return "Upload negado pela política do bucket (path fora do escopo do tenant).";
  }
  return "Falha no upload da foto.";
}

/**
 * Upload de foto de campo (T-66) — bucket `campo-fotos` (mig 0025) +
 * insert em `anexo` (entidade_tipo='aplicacao').
 *
 * SÓ-ONLINE v1 (decisão da fatia): chamado por server action com File do
 * FormData; binário NÃO entra na fila offline do T-60.
 * Path: `<tenant_id>/<obra_id>/<aplicacao_id>/<filename>`.
 */
export async function attachAplicacaoFoto(params: {
  aplicacaoId: string;
  obraId: string;
  file: File;
  /** 0199: identificador do envio (gerado no aparelho). O segundo envio igual devolve o mesmo anexo. */
  envioId?: string;
}): Promise<{ id?: string; error?: string }> {
  return attachFoto({
    entidadeTipo: "aplicacao",
    entidadeId: params.aplicacaoId,
    obraId: params.obraId,
    file: params.file,
    envioId: params.envioId,
    translateUploadError: translateStorageErrorCampo,
  });
}
