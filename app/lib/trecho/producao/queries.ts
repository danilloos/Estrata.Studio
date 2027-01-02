import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import {
  isEtapaServico,
  isProducaoUnidade,
  faixaOuNula,
  isTrechoPista,
  isTrechoSentido,
  type ProducaoUnidade,
} from "../status";
import type {
  ProducaoEtapaInsertPayload,
  ProducaoEtapaRow,
  ProducaoKpis,
} from "./schema";
import type { TrechoInsertPayload } from "../schema";
import { PRODUCAO_KPIS_ZERO } from "./schema";
import { fetchTrechoMap, translatePgError, type TrechoJoinRow } from "../_shared";

// A RPC `producao_definir_valor` falhou depois da inserção: quem vê valor informa na lista de produção ("Informar valor").
const AVISO_SEM_VALOR = "O lançamento foi salvo sem o valor em reais. O gestor ou o administrador informa o valor na lista de produção.";

const MSG_ERRO_VALOR: MensagensErroBanco = {
  rls: "Você não tem permissão para informar o valor em reais desta produção.",
  checagem: "O valor não pode ser gravado: o período não está aberto ou o valor é inválido.",
  padrao: "Não foi possível gravar o valor. Tente de novo.",
};

/**
 * Queries server-only de Produção por Etapa (T-29).
 *
 * Extraído de `lib/trecho/queries.ts` (1418 linhas) na fatia 1 do T-53.
 * Sub-domínios irmãos: `../aplicacao/queries.ts` e `../periodo/queries.ts`.
 *
 * **2-insert flow (createProducaoEtapa):** insert em `trecho` primeiro, depois
 * na filha com o `trecho_id` recém-criado. Mesmo padrão de `createAplicacao`.
 */

/**
 * Lista producoes_etapa de um período (JOIN trecho + empreiteira).
 *
 * Estratégia 2-query (mesmo padrão de listAplicacoes): producao_etapa +
 * nested select (empreiteira) + trecho em query separada, join client-side.
 *
 * Ordenação: etapa_servico ASC (agrupamento natural p/ SegmentedControl UI).
 */
export async function listProducaoByPeriodo(
  periodoId: string,
  obraId: string,
  podeVerValor = false
): Promise<{ rows: ProducaoEtapaRow[]; kpis: ProducaoKpis }> {
  const supabase = await createServerClient();

  // 1. Producoes + empreiteira.
  const { data, error } = await supabase
    .from("producao_etapa")
    .select(
      `
      id, periodo_medicao_id, trecho_id, empreiteira_id,
      etapa_servico, etapa_outro_descricao,
      quantidade, unidade,
      criado_em,
      empreiteira!inner ( id, nome )
      `
    )
    .eq("periodo_medicao_id", periodoId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .order("etapa_servico", { ascending: true })
    .order("criado_em", { ascending: false });

  if (error) {
    logger.warn({ err: error }, "[trecho.listProducaoByPeriodo]");
    return { rows: [], kpis: PRODUCAO_KPIS_ZERO };
  }
  if (!data || data.length === 0) {
    return { rows: [], kpis: PRODUCAO_KPIS_ZERO };
  }

  // 2. Trechos.
  const trechoIds = Array.from(
    new Set(
      data
        .map((p) => (p as { trecho_id: string }).trecho_id)
        .filter(Boolean)
    )
  );
  const trechoMap = await fetchTrechoMap(trechoIds);

  // 2b. Valor unitário (migration 0271): a coluna não é lida pela tabela; só a view devolve, e só a quem vê valor.
  const valores = new Map<string, number>();
  if (podeVerValor) {
    const { data: vw, error: vwErr } = await supabase
      .from("vw_producao_valor")
      .select("id, valor_unitario")
      .eq("periodo_id", periodoId)
      .eq("obra_id", obraId);
    if (vwErr) {
      logger.warn({ err: vwErr }, "[trecho.listProducaoByPeriodo.valor]");
    } else {
      for (const v of (vw ?? []) as Array<{ id: string; valor_unitario: number | string | null }>) {
        if (v.valor_unitario !== null && v.valor_unitario !== undefined) valores.set(v.id, Number(v.valor_unitario));
      }
    }
  }

  // 3. Join client-side.
  const rows: ProducaoEtapaRow[] = data
    .map((row) => normalizeProducaoRow(row, trechoMap))
    .filter((r): r is ProducaoEtapaRow => r !== null)
    .map((r) => ({ ...r, valor_unitario: valores.get(r.id) ?? null }));

  // 4. KPIs agregados por unidade.
  const kpis = computeProducaoKpis(rows);

  return { rows, kpis };
}

/**
 * Cria produção por etapa em 2 inserts sequenciais: trecho → producao_etapa.
 *
 * **Gate de status (crítico):** re-busca `periodo_medicao.status` antes do
 * insert. Se não for 'aberto', retorna erro. Defesa em profundidade: o
 * trigger `trg_pm_immutable` (mig 0013) protege o período, mas esta tabela
 * não tem trigger equivalente — a verificação app-side fecha a brecha.
 *
 * Retorna `{ id }` em sucesso ou `{ error }` em falha.
 */
export async function createProducaoEtapa(
  obraId: string,
  trechoPayload: TrechoInsertPayload,
  producaoPayload: ProducaoEtapaInsertPayload
): Promise<{ id?: string; error?: string; aviso?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();

  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  // 0. Gate: periodo_medicao.status === 'aberto'.
  const { data: periodo, error: periodoErr } = await supabase
    .from("periodo_medicao")
    .select("id, status")
    .eq("id", producaoPayload.periodo_medicao_id)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();

  if (periodoErr || !periodo) {
    return {
      error:
        "Período de medição não encontrado nesta obra ou acesso negado.",
    };
  }
  if (periodo.status !== "aberto") {
    return {
      error: `Período de medição ${periodo.status} — apenas períodos abertos aceitam lançamentos.`,
    };
  }

  // 1. Insert em trecho.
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
    logger.warn({ err: trechoErr }, "[trecho.createProducaoEtapa.trecho]");
    return { error: translatePgError(trechoErr) };
  }

  // 2. Insert em producao_etapa.
  const { data: producaoRow, error: producaoErr } = await supabase
    .from("producao_etapa")
    .insert({
      tenant_id: tenantId,
      obra_id: obraId,
      periodo_medicao_id: producaoPayload.periodo_medicao_id,
      trecho_id: trechoRow.id,
      empreiteira_id: producaoPayload.empreiteira_id,
      etapa_servico: producaoPayload.etapa_servico,
      etapa_outro_descricao: producaoPayload.etapa_outro_descricao,
      quantidade: producaoPayload.quantidade,
      unidade: producaoPayload.unidade,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (producaoErr || !producaoRow?.id) {
    logger.warn({ err: producaoErr }, "[trecho.createProducaoEtapa.producao]");
    return { error: translatePgError(producaoErr) };
  }

  // 3. Valor unitário (migration 0271): a coluna não aceita insert direto; a RPC confere permissão e período aberto.
  if (producaoPayload.valor_unitario !== null && producaoPayload.valor_unitario !== undefined) {
    const { error: valorErr } = await supabase.rpc("producao_definir_valor", {
      p_id: producaoRow.id,
      p_valor: producaoPayload.valor_unitario,
    });
    if (valorErr) {
      logger.warn({ err: valorErr }, "[trecho.createProducaoEtapa.valor]");
      // O lançamento existe: não é erro (o formulário ficaria cheio e convidaria a salvar de novo). Segue como sucesso com aviso.
      return { id: producaoRow.id, aviso: AVISO_SEM_VALOR };
    }
  }

  return { id: producaoRow.id };
}

/**
 * Grava (ou troca) o valor unitário de uma produção já lançada. A RPC confere permissão (`pode_ver_valor_obra`),
 * período aberto e o limite de 2 casas; a action já checou `podeVerValor`. Erro volta como frase em português.
 */
export async function definirValorProducao(producaoId: string, valor: number): Promise<{ error?: string }> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("producao_definir_valor", { p_id: producaoId, p_valor: valor });
  if (!error) return {};
  logger.warn({ err: error }, "[trecho.definirValorProducao]");
  // 22023 (mais de 2 casas) não tem classe própria em `classificarErroBanco`: o SQLSTATE decide.
  if (error.code === "22023") return { error: "O valor aceita no máximo 2 casas decimais." };
  return { error: mensagemErroBanco(error, MSG_ERRO_VALOR) };
}

function normalizeProducaoRow(
  row: unknown,
  trechoMap: Map<string, TrechoJoinRow>
): ProducaoEtapaRow | null {
  const r = row as Record<string, unknown>;
  const trechoId = (r.trecho_id as string | null) ?? null;
  if (!trechoId) return null;
  const trecho = trechoMap.get(trechoId);
  if (!trecho) return null;

  const etapaRaw = r.etapa_servico as string;
  if (!isEtapaServico(etapaRaw)) return null;
  const unidadeRaw = r.unidade as string;
  if (!isProducaoUnidade(unidadeRaw)) return null;

  const empNested =
    (r.empreiteira as { id: string; nome: string } | null) ?? null;
  if (!empNested) return null;

  return {
    id: r.id as string,
    periodo_medicao_id: r.periodo_medicao_id as string,
    trecho_id: trechoId,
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
    empreiteira_id: empNested.id,
    empreiteira_nome: empNested.nome,
    etapa_servico: etapaRaw,
    etapa_outro_descricao:
      (r.etapa_outro_descricao as string | null) ?? null,
    quantidade: Number(r.quantidade),
    unidade: unidadeRaw,
    valor_unitario:
      r.valor_unitario !== null && r.valor_unitario !== undefined
        ? Number(r.valor_unitario)
        : null,
    observacao: null,
    criado_em: r.criado_em as string,
  };
}

/**
 * Normaliza row de periodo_medicao (com JOIN empreiteira + count Map).
 */
function computeProducaoKpis(rows: ProducaoEtapaRow[]): ProducaoKpis {
  if (rows.length === 0) return PRODUCAO_KPIS_ZERO;
  const quantidade_total: Record<ProducaoUnidade, number> = {
    m3: 0,
    m2: 0,
    t: 0,
    ml: 0,
  };
  let valorTotal = 0;
  let hasValor = false;
  for (const r of rows) {
    quantidade_total[r.unidade] += r.quantidade;
    if (r.valor_unitario !== null) {
      valorTotal += r.quantidade * r.valor_unitario;
      hasValor = true;
    }
  }
  return {
    total_etapas: rows.length,
    quantidade_total,
    valor_total: hasValor ? valorTotal : null,
  };
}
