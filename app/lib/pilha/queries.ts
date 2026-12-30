import { logger } from "@/lib/logger";
import { mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { filtroLotesDaObra } from "@/lib/lote/escopo";
import { listFotosPorEntidade, attachFoto } from "@/lib/anexo/queries";
import {
  type PilhaSummary,
  type PilhaDetail,
  type PilhaStatus,
  type PilhaOption,
  type CreatePilhaRpcArgs,
  type LevantamentoHistorico,
  type LoteReutilizouRap,
} from "./schema";

/**
 * Queries server-only para Pilha de RAP (T-19).
 *
 * Todas exigem `requireUser` + `requireActiveObra` no caller (layout já
 * garantiu para rotas `(operacao)`, mas chamadas externas devem reforçar).
 *
 * RLS filtra por tenant+obra automaticamente: o JWT leva `tenant_id` e o
 * `current_tenant_id()` no Postgres + a policy `pilha_select` validam acesso.
 * O `obra_id` é filtrado explicitamente aqui (escopo ativo).
 *
 * Sobre a regra de status (DERIVADA):
 *   `status = "atencao"` quando `estoque_pilha.contaminacao` ∈ {"organica",
 *   "inorganica"} — material estranho identificado na pilha. Caso contrário
 *   "disponivel".
 *
 *   T-106 trocou a fonte da contaminação: era o último `levantamento_rap`,
 *   tabela sem nenhum caminho de escrita no sistema (nem form, nem RPC, nem
 *   seed), o que deixava o status estruturalmente preso em "disponivel".
 *   Volume e massa continuam vindo do levantamento — troca de fonte deles é
 *   outra fatia (o ledger 0059 é o sucessor natural), fora do escopo do T-106.
 */

interface PilhaRow {
  id: string;
  nome: string;
  usina_id: string | null;
  rodovia: string | null;
  km: string | null;
  municipio: string | null;
  latitude: number | null;
  longitude: number | null;
  atualizado_em: string;
  contaminacao: string | null;
}

interface LevantamentoRow {
  pilha_id: string;
  volume_m3: number;
  densidade: number | null;
  contaminacao: string | null;
}

/**
 * Lista pilhas da obra ativa com último levantamento (join client-side).
 *
 * Estratégia (decisão T-19, revisada T-113): 3 queries + join em Map em vez
 * de nested select no PostgREST.
 *
 *  1. SELECT pilhas WHERE obra_id ORDER BY atualizado_em DESC
 *  2. SELECT `vw_pilha_ultimo_levantamento` — a view já resolve o `DISTINCT
 *     ON pilha_id` server-side (T-113: antes baixava TODO o histórico de
 *     `levantamento_rap` das pilhas da obra só para reduzir ao mais recente
 *     client-side — o acervo do T-121 é o que fez esse custo doer de verdade).
 *  3. SELECT nomes de usina, só se alguma pilha tiver `usina_id`.
 *
 * Retorna [] em caso de erro (loga warning) — nunca lança para o cliente.
 */
export async function listPilhas(obraId: string): Promise<PilhaSummary[]> {
  const supabase = await createServerClient();

  // 1. Pilhas
  const { data: pilhasData, error: pilhasErr } = await supabase
    .from("estoque_pilha")
    .select(
      "id, nome, usina_id, rodovia, km, municipio, latitude, longitude, atualizado_em, contaminacao"
    )
    .eq("obra_id", obraId)
    .eq("ativo", true)
    .order("atualizado_em", { ascending: false });

  if (pilhasErr) {
    logger.warn({ err: pilhasErr }, "[pilha.listPilhas]");
    return [];
  }

  const pilhas = (pilhasData ?? []) as unknown as PilhaRow[];
  if (pilhas.length === 0) return [];

  // 2. Últimos levantamentos — já vem 1 linha por pilha (view T-113).
  const pilhaIds = pilhas.map((p) => p.id);
  const { data: levantData, error: levantErr } = await supabase
    .from("vw_pilha_ultimo_levantamento")
    .select("pilha_id, volume_m3, densidade, contaminacao")
    .in("pilha_id", pilhaIds);

  if (levantErr) {
    logger.warn({ err: levantErr }, "[pilha.listPilhas.levantamentos]");
    // Não aborta — retorna pilhas sem levantamento (status disponivel).
  }

  const ultimos = new Map<string, LevantamentoRow>();
  for (const row of (levantData ?? []) as unknown as LevantamentoRow[]) {
    ultimos.set(row.pilha_id, row);
  }

  // 3. Nomes de usina (T-97) — só busca se alguma pilha tiver usina_id.
  const usinaIds = [...new Set(pilhas.map((p) => p.usina_id).filter(Boolean))] as string[];
  const usinaNomes = new Map<string, string>();
  if (usinaIds.length > 0) {
    const { data: usinas } = await supabase.from("usina").select("id, nome").in("id", usinaIds);
    for (const u of (usinas ?? []) as { id: string; nome: string }[]) usinaNomes.set(u.id, u.nome);
  }

  return pilhas.map((p) => {
    const lev = ultimos.get(p.id);
    const volume_m3 = lev?.volume_m3 ?? null;
    const densidade = lev?.densidade ?? null;
    const massa_t =
      volume_m3 !== null && densidade !== null
        ? Number((volume_m3 * densidade).toFixed(3))
        : null;
    const contaminacao = p.contaminacao;
    const status: PilhaStatus = deriveStatus(contaminacao);
    return {
      id: p.id,
      nome: p.nome,
      status,
      usina_id: p.usina_id,
      usina_nome: p.usina_id ? usinaNomes.get(p.usina_id) ?? null : null,
      rodovia: p.rodovia,
      km: p.km,
      municipio: p.municipio,
      volume_m3,
      massa_t,
      contaminacao,
      latitude: p.latitude,
      longitude: p.longitude,
      atualizado_em: p.atualizado_em,
    };
  });
}

/**
 * Detalhe de uma pilha (T-20).
 *
 * Estratégia: 2 queries sequenciais (pilha → último levantamento). PostgREST
 * não suporta `DISTINCT ON`, então repetimos o padrão de T-19 (join client-
 * side do último levantamento via `order + limit 1`).
 *
 * Retorna null quando:
 *   - pilha não existe ou foi soft-deleted (`ativo=false`)
 *   - RLS bloqueou acesso (obra não acessível ao usuário)
 *   - erro de comunicação (loga warning, não lança)
 *
 * `criado_por_nome` (T-97): `estoque_pilha.criado_por` existe desde a fusão
 * com `patio_fresado` — resolvido via join com `app_user`, mesmo padrão de
 * `FresagemDetail.criado_por_nome`.
 */
export async function getPilha(
  id: string,
  obraId: string
): Promise<PilhaDetail | null> {
  const supabase = await createServerClient();

  // 1. Pilha (RLS filtra por tenant+obra automaticamente).
  const { data: pilhaRow, error } = await supabase
    .from("estoque_pilha")
    .select(
      "id, nome, usina_id, rodovia, km, municipio, sentido, cerca_tela, tipo_estoque, " +
        "latitude, longitude, observacao, criado_em, atualizado_em, criado_por, " +
        "contaminacao, teor_cap_residual_percent, umidade_percent, finos_percent"
    )
    .eq("id", id)
    .eq("obra_id", obraId)
    .eq("ativo", true)
    .maybeSingle();

  if (error || !pilhaRow) {
    if (error) logger.warn({ err: error }, "[pilha.getPilha]");
    return null;
  }

  const row = pilhaRow as unknown as {
    id: string;
    nome: string;
    usina_id: string | null;
    rodovia: string | null;
    km: string | null;
    municipio: string | null;
    sentido: string | null;
    cerca_tela: string | null;
    tipo_estoque: string | null;
    latitude: number | null;
    longitude: number | null;
    observacao: string | null;
    criado_em: string;
    atualizado_em: string;
    criado_por: string | null;
    contaminacao: string | null;
    teor_cap_residual_percent: number | null;
    umidade_percent: number | null;
    finos_percent: number | null;
  };

  // 2. Último levantamento + usina + criador em paralelo.
  const [{ data: levantRows }, { data: usinaRow }, { data: criadorRow }] = await Promise.all([
    supabase
      .from("levantamento_rap")
      .select("pilha_id, volume_m3, densidade, contaminacao, data")
      .eq("pilha_id", id)
      .order("data", { ascending: false })
      .limit(1),
    row.usina_id
      ? supabase.from("usina").select("nome").eq("id", row.usina_id).maybeSingle()
      : Promise.resolve({ data: null }),
    row.criado_por
      ? supabase.from("app_user").select("nome").eq("id", row.criado_por).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const lev = (levantRows?.[0] ?? null) as unknown as LevantamentoRow | null;

  // Computa massa_t + status (mesma lógica de listPilhas).
  const volume_m3 = lev?.volume_m3 ?? null;
  const densidade = lev?.densidade ?? null;
  const massa_t =
    volume_m3 !== null && densidade !== null
      ? Number((volume_m3 * densidade).toFixed(3))
      : null;
  const contaminacao = row.contaminacao;

  return {
    id: row.id,
    nome: row.nome,
    status: deriveStatus(contaminacao),
    usina_id: row.usina_id,
    usina_nome: (usinaRow?.nome as string | undefined) ?? null,
    rodovia: row.rodovia,
    km: row.km,
    municipio: row.municipio,
    volume_m3,
    massa_t,
    densidade,
    contaminacao,
    latitude: row.latitude,
    longitude: row.longitude,
    atualizado_em: row.atualizado_em,
    sentido: row.sentido,
    cerca_tela: row.cerca_tela,
    tipo_estoque: row.tipo_estoque,
    observacao: row.observacao,
    criado_em: row.criado_em,
    criado_por_nome: (criadorRow?.nome as string | undefined) ?? null,
    teor_cap_residual_percent: row.teor_cap_residual_percent,
    umidade_percent: row.umidade_percent,
    finos_percent: row.finos_percent,
  };
}

/**
 * Lista histórico de levantamentos de uma pilha (T-20 timeline).
 *
 * Ordenado por `data DESC`, limit 20 (suficiente para timeline visual).
 * `criado_por` resolvido em batch via 1 query adicional em `app_user`
 * (evita N+1; típico N≤20).
 *
 * Retorna [] em caso de erro (loga warning, não lança).
 */
export async function listLevantamentosByPilha(
  pilhaId: string,
  obraId: string
): Promise<LevantamentoHistorico[]> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("levantamento_rap")
    .select(
      "id, data, volume_m3, densidade, contaminacao, observacao, criado_em, criado_por"
    )
    .eq("pilha_id", pilhaId)
    .eq("obra_id", obraId)
    .order("data", { ascending: false })
    .limit(20);

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[pilha.listLevantamentosByPilha]");
    return [];
  }

  const rows = data as unknown as {
    id: string;
    data: string;
    volume_m3: number;
    densidade: number | null;
    contaminacao: string | null;
    observacao: string | null;
    criado_em: string;
    criado_por: string | null;
  }[];

  // Resolve nomes dos criado_por em batch.
  const userIds = [
    ...new Set(rows.map((r) => r.criado_por).filter((u): u is string => !!u)),
  ];
  const nomes = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: users } = await supabase
      .from("app_user")
      .select("id, nome")
      .in("id", userIds);
    for (const u of (users ?? []) as unknown as { id: string; nome: string }[]) {
      nomes.set(u.id, u.nome);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    data: row.data,
    volume_m3: row.volume_m3,
    densidade: row.densidade,
    contaminacao: row.contaminacao,
    observacao: row.observacao,
    criado_em: row.criado_em,
    criado_por_nome: row.criado_por ? nomes.get(row.criado_por) ?? null : null,
  }));
}

/**
 * Lista lotes que reutilizaram uma pilha (T-20 lista de reuso).
 *
 * Vem de `lote_usinagem WHERE pilha_id = $1` (FK adicionada em migration 0015).
 * Ordenado por `data_usinagem DESC`, limit 50.
 *
 * Retorna [] em caso de erro ou sem vínculos.
 */
export async function listLotesByPilha(
  pilhaId: string,
  obraId: string
): Promise<LoteReutilizouRap[]> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("lote_usinagem")
    .select("id, ticket, status, data_usinagem, quantidade_usinada_t")
    .eq("pilha_id", pilhaId)
    // T-250 fatia 4a: lote antigo da obra + lote novo das usinas que atendem a obra.
    .or(await filtroLotesDaObra(supabase, obraId))
    .order("data_usinagem", { ascending: false })
    .limit(50);

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[pilha.listLotesByPilha]");
    return [];
  }

  return data as unknown as LoteReutilizouRap[];
}

// ----------------------------------------------------------------------------
// T-21 — Disponibilidade de RAP para validação de novo lote
// ----------------------------------------------------------------------------

export interface DisponibilidadeRap {
  pilha_id: string;
  nome: string;
  volume_m3: number; // do último levantamento
  densidade: number | null; // do último levantamento
  massa_disponivel_t: number | null; // volume × densidade; null se sem levantamento
  massa_consumida_t: number; // SUM(lote_usinagem.quantidade_usinada_t)
}

/**
 * Calcula disponibilidade de RAP de uma pilha para validação de novo lote
 * (T-21). Combina:
 *   - Pilha (RLS filtra por obra_id).
 *   - Último levantamento (volume + densidade → massa disponível).
 *   - SUM(quantidade_usinada_t) dos lotes já vinculados.
 *
 * Retorna null quando a pilha não existe / foi soft-deleted / RLS bloqueou.
 * `massa_disponivel_t` null significa "sem levantamento" — caller deve
 * bloquear criação de lote com pilha sem estoque conhecido.
 *
 * Não lança — loga warning em erro de comunicação e devolve null/valores parciais.
 */
export async function getDisponibilidadeRap(
  pilhaId: string,
  obraId: string
): Promise<DisponibilidadeRap | null> {
  const supabase = await createServerClient();

  // 1. Pilha (RLS filtra por tenant+obra automaticamente).
  const { data: pilhaRow, error: pErr } = await supabase
    .from("estoque_pilha")
    .select("id, nome")
    .eq("id", pilhaId)
    .eq("obra_id", obraId)
    .eq("ativo", true)
    .maybeSingle();

  if (pErr || !pilhaRow) {
    if (pErr) logger.warn({ err: pErr }, "[pilha.getDisponibilidadeRap.pilha]");
    return null;
  }

  // 2. Último levantamento (view T-113 — mesma definição de "mais recente"
  //    usada por `listPilhas`/`listPilhasForLoteSelect`, com desempate por
  //    `criado_em`) + SUM dos lotes, em paralelo.
  const [levRes, sumRes] = await Promise.all([
    supabase
      .from("vw_pilha_ultimo_levantamento")
      .select("volume_m3, densidade")
      .eq("pilha_id", pilhaId)
      .maybeSingle(),
    supabase
      .from("lote_usinagem")
      .select("quantidade_usinada_t")
      .eq("pilha_id", pilhaId)
      .or(await filtroLotesDaObra(supabase, obraId)),
  ]);

  if (levRes.error) {
    logger.warn({ err: levRes.error }, "[pilha.getDisponibilidadeRap.levantamento]");
  }
  if (sumRes.error) {
    logger.warn({ err: sumRes.error }, "[pilha.getDisponibilidadeRap.sum]");
  }

  const lev = (levRes.data ?? null) as unknown as
    | { volume_m3: number; densidade: number | null }
    | null;

  const volume_m3 = lev?.volume_m3 ?? null;
  const densidade = lev?.densidade ?? null;
  const massa_disponivel_t =
    volume_m3 !== null && densidade !== null
      ? Number((volume_m3 * densidade).toFixed(3))
      : null;

  // SUM client-side (PostgREST sem RPC não agrega). N típico por pilha < 20.
  const lotes =
    (sumRes.data ?? []) as unknown as { quantidade_usinada_t: number }[];
  const massa_consumida_t = lotes.reduce(
    (acc, l) => acc + Number(l.quantidade_usinada_t ?? 0),
    0
  );

  const row = pilhaRow as unknown as { id: string; nome: string };

  return {
    pilha_id: row.id,
    nome: row.nome,
    volume_m3: volume_m3 ?? 0,
    densidade,
    massa_disponivel_t,
    massa_consumida_t,
  };
}

/**
 * Lista pilhas disponíveis para o <select> "Pilha de RAP" no form de lote
 * (T-21). Retorna apenas pilhas ativas COM pelo menos um levantamento — pilha
 * sem levantamento não tem massa conhecida e seria rejeitada pela validação.
 *
 * Inclui massa consumida para o form exibir hint visual do tipo:
 *   "Pilha Norte · 50,00 t disponíveis (30,00 t já consumidas)".
 *
 * Estratégia (T-113 — antes chamava `getDisponibilidadeRap()` por pilha via
 * `Promise.all`: 1 + 3N queries, N = pilhas ativas da obra. Reescrito para
 * 3 queries TOTAIS, mesmo padrão de `listPilhas`):
 *  1. Pilhas ativas da obra.
 *  2. Últimos levantamentos em batch via `vw_pilha_ultimo_levantamento`.
 *  3. `lote_usinagem` de todas as pilhas numa query só, SUM reduzido
 *     client-side por `pilha_id` (PostgREST sem RPC não agrega — mesmo
 *     motivo documentado em `getDisponibilidadeRap`).
 */
export async function listPilhasForLoteSelect(
  obraId: string
): Promise<DisponibilidadeRap[]> {
  const supabase = await createServerClient();

  // 1. Pilhas ativas da obra
  const { data: pilhasData, error: pErr } = await supabase
    .from("estoque_pilha")
    .select("id, nome")
    .eq("obra_id", obraId)
    .eq("ativo", true)
    .order("nome", { ascending: true });

  if (pErr || !pilhasData?.length) {
    if (pErr) logger.warn({ err: pErr }, "[pilha.listPilhasForLoteSelect]");
    return [];
  }

  const pilhas = pilhasData as unknown as { id: string; nome: string }[];
  const pilhaIds = pilhas.map((p) => p.id);

  // 2. Últimos levantamentos + 3. SUM de lotes, em paralelo (batch, não N+1).
  const [levRes, sumRes] = await Promise.all([
    supabase
      .from("vw_pilha_ultimo_levantamento")
      .select("pilha_id, volume_m3, densidade")
      .in("pilha_id", pilhaIds),
    supabase
      .from("lote_usinagem")
      .select("pilha_id, quantidade_usinada_t")
      .in("pilha_id", pilhaIds)
      .or(await filtroLotesDaObra(supabase, obraId)),
  ]);

  if (levRes.error) {
    logger.warn({ err: levRes.error }, "[pilha.listPilhasForLoteSelect.levantamentos]");
  }
  if (sumRes.error) {
    logger.warn({ err: sumRes.error }, "[pilha.listPilhasForLoteSelect.lotes]");
  }

  const levantamentos = new Map<
    string,
    { volume_m3: number; densidade: number | null }
  >();
  for (const row of (levRes.data ?? []) as unknown as {
    pilha_id: string;
    volume_m3: number;
    densidade: number | null;
  }[]) {
    levantamentos.set(row.pilha_id, row);
  }

  const consumido = new Map<string, number>();
  for (const row of (sumRes.data ?? []) as unknown as {
    pilha_id: string;
    quantidade_usinada_t: number;
  }[]) {
    consumido.set(
      row.pilha_id,
      (consumido.get(row.pilha_id) ?? 0) + Number(row.quantidade_usinada_t ?? 0)
    );
  }

  const results: DisponibilidadeRap[] = pilhas.map((p) => {
    const lev = levantamentos.get(p.id);
    const volume_m3 = lev?.volume_m3 ?? null;
    const densidade = lev?.densidade ?? null;
    const massa_disponivel_t =
      volume_m3 !== null && densidade !== null
        ? Number((volume_m3 * densidade).toFixed(3))
        : null;
    return {
      pilha_id: p.id,
      nome: p.nome,
      volume_m3: volume_m3 ?? 0,
      densidade,
      massa_disponivel_t,
      massa_consumida_t: consumido.get(p.id) ?? 0,
    };
  });

  // Filtra: pilhas com levantamento (massa_disponivel_t !== null)
  return results.filter((r) => r.massa_disponivel_t !== null);
}

export async function listPilhasForSelect(obraId: string): Promise<PilhaOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("estoque_pilha")
    .select("id, nome")
    .eq("obra_id", obraId)
    .eq("ativo", true)
    .order("nome", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[pilha.listPilhasForSelect]");
    return [];
  }
  return data as unknown as PilhaOption[];
}

/**
 * Pilhas de ESTRADA (`usina_id is null`) pro select "Pilha de origem" da
 * Transferência de RAP (T-98) — pilha que já mora dentro de uma usina não
 * é origem de transferência (o volume dela já entra no saldo da usina via
 * `vw_estoque_rap_saldo` caminho b, ver 0059).
 */
export async function listPilhasEstradaForSelect(obraId: string): Promise<PilhaOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("estoque_pilha")
    .select("id, nome")
    .eq("obra_id", obraId)
    .eq("ativo", true)
    .is("usina_id", null)
    .order("nome", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[pilha.listPilhasEstradaForSelect]");
    return [];
  }
  return data as unknown as PilhaOption[];
}

/**
 * Cria pilha via RPC `create_pilha` (security definer).
 *
 * Diferença vs NF-e/Lote: o RPC faz o INSERT internamente, validando
 * `user_has_obra(p_obra_id)` e computando `geom` a partir de (lat, lng).
 * Como o RPC é security definer, ele contorna RLS — a validação de acesso
 * acontece dentro do RPC (raise SQLSTATE 42501 se falhar).
 *
 * Não buscamos `tenant_id` em `app_user` — o RPC lê via `current_tenant_id()`.
 * Menos 1 query e menos modo de falha.
 *
 * Retorna `{ id }` em sucesso ou `{ error }` em falha.
 */
export async function createPilha(
  args: CreatePilhaRpcArgs
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  // requireUser é chamado pela action; aqui confiamos no JWT do ssrClient.

  const { data, error } = await supabase.rpc("create_pilha", args);

  if (error) {
    logger.warn({ err: error }, "[pilha.createPilha]");
    return { error: translatePgError(error) };
  }

  const row = data as unknown as { id?: string } | null;
  if (!row?.id) {
    return { error: "Pilha criada, mas sem ID retornado do servidor." };
  }

  return { id: row.id };
}

/**
 * Deriva status de exibição a partir do valor bruto de `contaminacao`.
 *
 * Regra documentada na header do arquivo. Exportada para testes diretos.
 */
export function deriveStatus(contaminacao: string | null): PilhaStatus {
  if (contaminacao === "organica" || contaminacao === "inorganica") {
    return "atencao";
  }
  return "disponivel";
}

/** Traduz mensagens comuns do Postgres para pt-BR amigável ao usuário. */
function translatePgError(err: ErroBancoEntrada | null | undefined): string {
  const msg = err?.message ?? "";
  // RPC create_pilha: 42501 explícito com texto próprio.
  if (/Acesso negado à obra/i.test(msg)) return "Acesso negado: você não tem permissão nesta obra.";
  // RPC create_pilha: 23514 explícito. Outro CHECK da tabela cai no padrão.
  if (/Latitude e longitude devem ser informados juntos/i.test(msg)) {
    return "Latitude e longitude devem ser informados juntos (ambos ou nenhum).";
  }
  // Unique (obra_id, nome): `uq_pilha_obra_nome` (migration 0011).
  return mensagemErroBanco(err, {
    duplicado: "Já existe uma pilha com este nome nesta obra.",
    rls: "Acesso negado: você não tem permissão nesta obra.",
    padrao: "Falha ao salvar pilha.",
  });
}

// ---------------------------------------------------------------------------
// Fotos (T-110) — `anexo` polimórfico (entidade_tipo='pilha') + bucket
// `campo-fotos` (mesmo bucket do T-66; componente `FotosCampoPanel`
// generalizado nesta task). Path próprio: `<tenant>/pilha/<pilha_id>/<ts>-<nome>`.
// ---------------------------------------------------------------------------

export interface PilhaFotoRow {
  id: string;
  storage_key: string;
  nome_arquivo: string | null;
  url: string;
}

/**
 * Lista fotos (anexos) da pilha com signed URLs (bucket privado).
 *
 * `createSignedUrls` em lote (não 1 chamada por foto) — lição do N+1 do
 * T-113 (`jazida.listPontoFotos`): aplicada aqui desde o início, não como
 * correção posterior.
 */
export async function listPilhaFotos(pilhaId: string): Promise<PilhaFotoRow[]> {
  return listFotosPorEntidade("pilha", pilhaId);
}

/**
 * Upload de foto de campo da pilha (T-110) — insert em `anexo`
 * (entidade_tipo='pilha') + bucket `campo-fotos`, mesmo padrão de
 * `trecho.attachAplicacaoFoto` (T-66).
 */
export async function attachPilhaFoto(params: {
  pilhaId: string;
  obraId: string;
  file: File;
  /** 0203: identificador do envio (gerado no aparelho). O segundo envio igual devolve o mesmo anexo. */
  envioId?: string;
}): Promise<{ id?: string; error?: string }> {
  return attachFoto({
    entidadeTipo: "pilha",
    entidadeId: params.pilhaId,
    obraId: params.obraId,
    file: params.file,
    envioId: params.envioId,
  });
}
