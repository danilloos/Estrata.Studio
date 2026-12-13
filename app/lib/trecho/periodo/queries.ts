import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import {
  JUSTIFICATIVA_MIN,
  isPeriodoMedicaoStatus,
  podeTransitarPeriodo,
  type PeriodoMedicaoStatus,
} from "../status";
import type { AplicacaoAbertaDoPeriodo, PeriodoMedicaoDetalhe, PeriodoMedicaoListRow } from "./schema";
import { classificarErroBanco, mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { APLICACAO_STATUS_ABERTA } from "@/lib/trecho/aplicacao/schema";


/** Frase de quem tenta sair de `aberto` com aplicação aberta (pré-checagem e PM002 do banco). */
function msgAplicacoesAbertas(n?: number): string {
  const qtd = n === undefined ? "aplicações abertas" : n === 1 ? "1 aplicação aberta" : `${n} aplicações abertas`;
  return `O período tem ${qtd}: informe a área e feche cada aplicação antes de fechar o período.`;
}

// Frases da troca de status do período; a classe do erro vem de `classificarErroBanco` (SQLSTATE).
const MSG_ERRO_STATUS: MensagensErroBanco = {
  periodo_com_aplicacao_aberta: msgAplicacoesAbertas(),
  rls: "Acesso negado: apenas admin ou gestor da obra altera o status do período.",
  checagem: `O banco recusou a troca de status: confira o status atual e, para reabrir, use uma justificativa nova de pelo menos ${JUSTIFICATIVA_MIN} caracteres.`,
  padrao: "Falha ao atualizar o status do período. Tente novamente; se persistir, contate o suporte.",
};

const MSG_REABERTURA_REPETIDA = "Use uma justificativa diferente da reabertura anterior.";

/**
 * Queries server-only de Período de Medição (T-29 + T-29.B + T-29.D).
 *
 * Extraído de `lib/trecho/queries.ts` (1418 linhas) na fatia 1 do T-53.
 * Sub-domínios irmãos: `../aplicacao/queries.ts` e `../producao/queries.ts`.
 *
 * A máquina de estados (`aberto → em_fechamento → fechado`) é validada em
 * `podeTransitarPeriodo` (`../status`) **e** no banco — defense in depth, ver
 * T-29.B. `updatePeriodoStatus` não é o único gate.
 */

// ----------------------------------------------------------------------------
// T-29 — Períodos de Medição (lista + detalhe)
// ----------------------------------------------------------------------------

/**
 * Lista períodos de medição da obra ativa, ordenados por mes_referencia DESC.
 *
 * JOIN com `empreiteira` para nome. COUNT de producao_etapa seria ideal via
 * subquery, mas PostgREST não suporta agregação direta — buscamos via 2ª query
 * e juntamos client-side. Espelha padrão 2-query de listAplicacoes.
 */
export async function listPeriodosMedicao(
  obraId: string
): Promise<PeriodoMedicaoListRow[]> {
  const supabase = await createServerClient();

  // 1. Períodos + empreiteira.
  const { data, error } = await supabase
    .from("periodo_medicao")
    .select(
      `
      id, mes_referencia, numero, status,
      aberto_em, fechado_em, valor_acumulado,
      empreiteira_id, criado_em,
      empreiteira!inner ( id, nome )
      `
    )
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .order("mes_referencia", { ascending: false })
    .order("numero", { ascending: false });

  if (error) {
    logger.warn({ err: error }, "[trecho.listPeriodosMedicao]");
    return [];
  }
  if (!data || data.length === 0) return [];

  // 2. COUNT de producao_etapa por periodo_id.
  const periodoIds = data.map((p) => (p as { id: string }).id);
  const { data: countsData, error: countsErr } = await supabase
    .from("producao_etapa")
    .select("periodo_medicao_id")
    .in("periodo_medicao_id", periodoIds)
    .is("excluido_em", null);

  if (countsErr) {
    logger.warn({ err: countsErr }, "[trecho.listPeriodosMedicao.counts]");
    // não fatal — segue com qtd_etapas=0
  }

  const counts = new Map<string, number>();
  for (const r of countsData ?? []) {
    const pid = (r as { periodo_medicao_id: string }).periodo_medicao_id;
    counts.set(pid, (counts.get(pid) ?? 0) + 1);
  }

  return data
    .map((row) => normalizePeriodoRow(row, counts))
    .filter((r): r is PeriodoMedicaoListRow => r !== null);
}

/**
 * Busca um período de medição por id (com JOIN empreiteira).
 *
 * RLS filtra por tenant+obra: se o id não existe OU não é acessível pelo
 * usuário (outro tenant/obra), retorna `null`. O caller deve chamar
 * `notFound()` do Next nesse caso. `obraId` reforça o escopo ativo.
 */
export async function getPeriodoMedicao(
  periodoId: string,
  obraId: string
): Promise<PeriodoMedicaoDetalhe | null> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("periodo_medicao")
    .select(
      `
      id, mes_referencia, numero, status,
      aberto_em, fechado_em, valor_acumulado,
      empreiteira_id, criado_em, atualizado_em,
      empreiteira!inner ( id, nome )
      `
    )
    .eq("id", periodoId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[trecho.getPeriodoMedicao]");
    return null;
  }
  if (!data) return null;

  // COUNT de producao_etapa.
  const { count, error: countErr } = await supabase
    .from("producao_etapa")
    .select("id", { count: "exact", head: true })
    .eq("periodo_medicao_id", periodoId)
    .is("excluido_em", null);

  if (countErr) {
    logger.warn({ err: countErr }, "[trecho.getPeriodoMedicao.count]");
  }

  const counts = new Map<string, number>();
  counts.set(periodoId, count ?? 0);

  const base = normalizePeriodoRow(data, counts);
  if (!base) return null;

  return {
    ...base,
    atualizado_em: ((data as { atualizado_em?: string }).atualizado_em) ?? null,
  };
}

// ----------------------------------------------------------------------------
// T-29.D — Abertura de novo período de medição
// ----------------------------------------------------------------------------

/**
 * Abre um novo período de medição (T-29.D).
 *
 * `numero` é sequencial por (obra, empreiteira) — calculado aqui como
 * `count + 1` (inclui períodos excluídos/cancelados para nunca reusar um
 * número já emitido, mesmo que o período tenha sido soft-deleted).
 *
 * A RLS (`pm_insert`, mig 0013) já restringe quem pode abrir período
 * (admin do tenant ou gestor da obra) — este INSERT roda no client normal,
 * sujeito a RLS, não no admin client.
 */
export async function createPeriodoMedicao(
  obraId: string,
  empreiteiraId: string,
  mesReferencia: string
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();

  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { count, error: countErr } = await supabase
    .from("periodo_medicao")
    .select("id", { count: "exact", head: true })
    .eq("obra_id", obraId)
    .eq("empreiteira_id", empreiteiraId);

  if (countErr) {
    logger.warn({ err: countErr }, "[trecho.createPeriodoMedicao.count]");
    return { error: "Falha ao calcular o número sequencial do período." };
  }

  const { data: row, error } = await supabase
    .from("periodo_medicao")
    .insert({
      tenant_id: tenantId,
      obra_id: obraId,
      empreiteira_id: empreiteiraId,
      mes_referencia: mesReferencia,
      numero: (count ?? 0) + 1,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error || !row?.id) {
    logger.warn({ err: error }, "[trecho.createPeriodoMedicao]");
    if ((error as { code?: string } | null)?.code === "23505") {
      return {
        error: "Já existe um período aberto para esta empreiteira neste mês.",
      };
    }
    if (/violates row-level security policy/i.test(error?.message ?? "")) {
      return { error: "Acesso negado: apenas admin ou gestor da obra abre período." };
    }
    return { error: "Falha ao abrir o período de medição. Tente novamente; se persistir, contate o suporte." };
  }

  return { id: row.id };
}

// ----------------------------------------------------------------------------
// T-29.B — Transição de status do período (aberto → em_fechamento → fechado)
// ----------------------------------------------------------------------------

/**
 * Atualiza o status do período de medição (T-29.B).
 *
 * **Defense in depth:** re-busca `periodo_medicao.status` antes do UPDATE e
 * valida que a transição é permitida via `podeTransitarPeriodo`. O trigger DB
 * `trg_pm_immutable` (mig 0013) já bloqueia UPDATEs em rows `fechado` (exceto
 * `→ cancelado`), mas este check app-side fecha a brecha entre leitura e
 * escrita e surfaca erro pt-BR antes do Postgres rejeitar a operação.
 *
 * **Cálculo de `valor_acumulado` (destino='fechado'):** soma de
 * `(quantidade × valor_unitario)` em `producao_etapa` do período. Produções
 * com `valor_unitario = null` contribuem com 0 (não bloqueiam fechamento —
 * o valor contratual pode não ter sido preenchido no lançamento).
 *
 * **Timestamp `fechado_em`:** seta `now()` ao fechar; limpa (NULL) ao reabrir
 * para `aberto`. Outros status não tocam o timestamp.
 *
 * **Reabrir período fechado (T-272 F7):** grava `justificativa_reabertura` (>= `JUSTIFICATIVA_MIN`
 * caracteres); a trigger da 0163 exige admin/gestor e texto diferente do anterior.
 *
 * Retorna `{ id, valor_acumulado? }` em sucesso ou `{ error }` em falha.
 */
export async function updatePeriodoStatus(
  periodoId: string,
  obraId: string,
  novoStatus: PeriodoMedicaoStatus,
  justificativa?: string
): Promise<{
  id?: string;
  error?: string;
  valor_acumulado?: number | null;
}> {
  const supabase = await createServerClient();
  await requireUser();

  // 1. Busca período atual (status corrente).
  const { data: periodo, error: periodoErr } = await supabase
    .from("periodo_medicao")
    .select("id, status")
    .eq("id", periodoId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();

  if (periodoErr || !periodo) {
    return {
      error: "Período de medição não encontrado nesta obra ou acesso negado.",
    };
  }

  const statusAtual: PeriodoMedicaoStatus = isPeriodoMedicaoStatus(
    periodo.status
  )
    ? periodo.status
    : "aberto";

  if (!podeTransitarPeriodo(statusAtual, novoStatus)) {
    return {
      error: `Transição ${statusAtual} → ${novoStatus} não é permitida.`,
    };
  }

  const reabreFechado = statusAtual === "fechado" && novoStatus === "aberto";
  const justificativaReabertura = justificativa?.trim() ?? "";
  if (reabreFechado && justificativaReabertura.length < JUSTIFICATIVA_MIN) {
    return { error: `Justifique a reabertura do período (mínimo ${JUSTIFICATIVA_MIN} caracteres).` };
  }

  // 1b. T-272 F8: sair de `aberto` exige zero aplicações abertas (o banco também recusa, PM002).
  if (statusAtual === "aberto" && novoStatus !== "aberto") {
    const abertas = await listAplicacoesAbertasDoPeriodo(periodoId, obraId);
    if (abertas.length > 0) return { error: msgAplicacoesAbertas(abertas.length) };
  }

  // 2. Calcula valor_acumulado quando destino='fechado'.
  let valorAcumulado: number | null = null;
  if (novoStatus === "fechado") {
    const { data: producoes, error: prodErr } = await supabase
      .from("producao_etapa")
      .select("quantidade, valor_unitario")
      .eq("periodo_medicao_id", periodoId)
      .is("excluido_em", null);

    if (prodErr) {
      logger.warn({ err: prodErr }, "[trecho.updatePeriodoStatus.kpis]");
      return { error: "Falha ao calcular o valor acumulado do período. Tente novamente; se persistir, contate o suporte." };
    }

    let total = 0;
    for (const r of (producoes ?? []) as Array<{
      quantidade: number | string;
      valor_unitario: number | string | null;
    }>) {
      const q = Number(r.quantidade);
      const vu =
        r.valor_unitario !== null && r.valor_unitario !== undefined
          ? Number(r.valor_unitario)
          : null;
      if (Number.isFinite(q) && vu !== null && Number.isFinite(vu)) {
        total += q * vu;
      }
    }
    // Arredonda para 2 casas (precisão da coluna numeric(16,2)).
    valorAcumulado = Math.round(total * 100) / 100;
  }

  // 3. UPDATE do período.
  // T-61.1 (LWW hardening): base do patch carimba client_updated_at (hora do
  // SERVER) — escrita online participa da arbitragem LWW da RPC de sync
  // (mig 0023). client_op_id não é tocado (identidade de op offline).
  const patch: Record<string, unknown> = {
    status: novoStatus,
    client_updated_at: new Date().toISOString(),
  };
  if (novoStatus === "fechado") {
    patch.fechado_em = new Date().toISOString();
    patch.valor_acumulado = valorAcumulado;
  } else if (novoStatus === "aberto") {
    // Reabrindo — limpa timestamp e valor_acumulado (será recalculado ao
    // fechar novamente). Era um snapshot, não representa mais o estado atual.
    patch.fechado_em = null;
    patch.valor_acumulado = null;
    if (reabreFechado) patch.justificativa_reabertura = justificativaReabertura;
  }

  const { error: updateErr } = await supabase
    .from("periodo_medicao")
    .update(patch)
    .eq("id", periodoId)
    .eq("obra_id", obraId);

  if (updateErr) {
    logger.warn({ err: updateErr }, "[trecho.updatePeriodoStatus]");
    // Reabrir fechado: o app já recusou texto curto acima, então a recusa de checagem da trigger só pode ser
    // justificativa igual à da reabertura anterior (mesmo SQLSTATE 23514 para as duas causas).
    if (reabreFechado && classificarErroBanco(updateErr) === "checagem") {
      return { error: MSG_REABERTURA_REPETIDA };
    }
    return { error: mensagemErroBanco(updateErr, MSG_ERRO_STATUS) };
  }

  return { id: periodoId, valor_acumulado: valorAcumulado };
}

/**
 * Aplicações por descarga ainda abertas no período (T-272 F8, DECISÃO-135): impedem sair de `aberto`.
 * Erro de leitura devolve lista vazia; o gatilho do banco (PM002) continua sendo a trava final.
 */
export async function listAplicacoesAbertasDoPeriodo(
  periodoId: string,
  obraId: string
): Promise<AplicacaoAbertaDoPeriodo[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("aplicacao_cbuq")
    .select("id, data_aplicacao, quantidade_t, trecho!inner ( rodovia, km_inicial, km_final )")
    .eq("obra_id", obraId)
    .eq("periodo_medicao_id", periodoId)
    .eq("por_descarga", true)
    .is("fechada_em", null)
    .is("excluido_em", null)
    .in("status", [...APLICACAO_STATUS_ABERTA])
    .gt("quantidade_t", 0)
    .order("data_aplicacao", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[trecho.listAplicacoesAbertasDoPeriodo]");
    return [];
  }
  return ((data ?? []) as unknown[]).flatMap((row) => {
    const r = row as Record<string, unknown>;
    const t = (Array.isArray(r.trecho) ? r.trecho[0] : r.trecho) as
      | { rodovia: string; km_inicial: number | string; km_final: number | string }
      | null
      | undefined;
    if (!t) return [];
    return [
      {
        id: r.id as string,
        data_aplicacao: r.data_aplicacao as string,
        quantidade_t: Number(r.quantidade_t),
        rodovia: t.rodovia,
        km_inicial: Number(t.km_inicial),
        km_final: Number(t.km_final),
      },
    ];
  });
}

function normalizePeriodoRow(
  row: unknown,
  counts: Map<string, number>
): PeriodoMedicaoListRow | null {
  const r = row as Record<string, unknown>;
  const empNested =
    (r.empreiteira as { id: string; nome: string } | null) ?? null;
  if (!empNested) return null;
  const statusRaw = r.status as string;
  if (!isPeriodoMedicaoStatus(statusRaw)) return null;

  const id = r.id as string;
  return {
    id,
    mes_referencia: r.mes_referencia as string,
    numero: Number(r.numero),
    status: statusRaw,
    aberto_em: r.aberto_em as string,
    fechado_em: (r.fechado_em as string | null) ?? null,
    valor_acumulado:
      r.valor_acumulado !== null && r.valor_acumulado !== undefined
        ? Number(r.valor_acumulado)
        : null,
    empreiteira_id: empNested.id,
    empreiteira_nome: empNested.nome,
    qtd_etapas: counts.get(id) ?? 0,
    criado_em: r.criado_em as string,
  };
}
