import "server-only";
import { cache } from "react";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { requireUser } from "@/lib/auth";
import { isLoteStatus, type LoteStatus } from "../status";
import type { LoteAplicacaoVinculada, LoteDetalhe } from "../schema";
import {
  motivoAplicacaoToBadgeStatus,
  type MotivoAplicacao,
} from "@/lib/trecho/status";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import { normalizeListRow, translatePgError } from "../_shared";
import { dispararSaidaLoteAutomatica } from "../saida/queries";
import { filtroLotesDaObra } from "../escopo";
import { MEDIA_LOTE_STATUS_ELEGIVEIS, type FichaMediaLote } from "@/lib/domain/usinagem/media_lote";

/**
 * Detalhe do Lote (T-16) + transições de status + FP + aplicações vinculadas.
 * Extraído do núcleo na fatia 5 do T-53.
 *
 * `updateLoteStatus` é quem dispara o funil control-usina ao liberar o lote —
 * a chamada a `dispararSaidaLoteAutomatica` (`../saida/queries`) é envolvida em
 * try/catch de propósito: o funil é efeito colateral, não pode derrubar a
 * transição de status.
 */

// ----------------------------------------------------------------------------
// Queries do Detalhe (T-16)
// ----------------------------------------------------------------------------

/**
 * Busca um lote de usinagem por id com JOIN projeto_dosagem + LEFT JOIN
 * nota_fiscal (via `nfe_id` FK adicionada em T-13 / migration 0010).
 *
 * RLS filtra por tenant+obra: se o id não existe OU existe mas não é
 * acessível pelo usuário (outro tenant/obra), retorna `null`. O caller
 * (server page) deve chamar `notFound()` do Next nesse caso — produz 404 real.
 *
 * `obraId` reforça o escopo ativo (cookie). Em teoria redundante com RLS,
 * mas evita edge cases de cookie de obra ficar inconsistente com JWT
 * (mesma decisão que `getNfeById` em lib/nfe/queries.ts).
 *
 * Espelha o padrão T-12 (NF-e Detalhe): `.maybeSingle()` retorna null em vez
 * de erro para id inexistente/inacessível.
 */
export async function getLoteById(
  id: string,
  obraId: string
): Promise<LoteDetalhe | null> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("lote_usinagem")
    .select(
      `
      id, ticket, data_usinagem, quantidade_usinada_t, status,
      teor_ligante_aferido, teor_rap_aferido,
      usina, temperatura_mistura, temperatura_ambiente,
      umidade_percent, linha_usinagem,
      placa_caminhao, rodovia, km,
      dosagem_id,
      dosagem:projeto_dosagem(numero, tipo_ligante, teor_ligante_alvo),
      nfe_id, nf:nota_fiscal(id, numero),
      pilha_id, pilha:estoque_pilha(id, nome),
      cenario_contratual,
      observacao, criado_em, atualizado_em, criado_por,
      codigo, fechado_em
      `
    )
    .eq("id", id)
    .or(await filtroLotesDaObra(supabase, obraId))
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[lote.getLoteById]");
    return null;
  }

  if (!data) return null;
  return normalizeDetalheRow(data);
}

/**
 * Número da nota de ligante do lote para quem não lê a nota com preço (fiscal da usina, 0248). Nulo se a nota está fora
 * do alcance da pessoa ou se a leitura falhou: a tela diz só que há nota vinculada.
 */
export async function numeroDaNotaDaUsina(notaId: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("vw_nota_fiscal_usina").select("numero").eq("id", notaId).maybeSingle();
  if (error) logger.warn({ err: error }, "[lote.numeroDaNotaDaUsina]");
  return (data?.numero as string | undefined) ?? null;
}

/** Fator de pagamento do lote (0180: tabela própria `lote_usinagem_fp`, fechada a quem não vê relatórios). */
export type FatoresDoLote = Pick<
  LoteDetalhe,
  "fp_calculado" | "fp_status" | "fp_parametro_limitante" | "fp_calculado_em"
>;

const FP_VAZIO: FatoresDoLote = { fp_calculado: null, fp_status: null, fp_parametro_limitante: null, fp_calculado_em: null };

/**
 * Lê o fator de pagamento do lote. SÓ o chamador que já provou `podeVerRelatorios` deve chamar: quem não vê
 * relatórios recebe 0 linhas do banco de qualquer forma (política `so_quem_ve_relatorios`), e a página nem pergunta.
 * Tipos normalizados na fronteira: numeric chega como texto pelo driver direto e como número pela API de dados;
 * timestamp chega como `Date` pelo driver direto e como texto pela API de dados.
 * Erro de leitura devolve vazio (a tela mostra "sem cálculo"), nunca derruba a página.
 */
export async function getFpDoLote(loteId: string): Promise<FatoresDoLote> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lote_usinagem_fp")
    .select("fp_calculado, fp_status, fp_parametro_limitante, fp_calculado_em")
    .eq("lote_id", loteId)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[lote.getFpDoLote]");
    return FP_VAZIO;
  }
  if (!data) return FP_VAZIO;
  const r = data as Record<string, unknown>;
  return {
    fp_calculado: r.fp_calculado !== null && r.fp_calculado !== undefined ? Number(r.fp_calculado) : null,
    fp_status: (r.fp_status as FatoresDoLote["fp_status"]) ?? null,
    fp_parametro_limitante: (r.fp_parametro_limitante as string | null) ?? null,
    fp_calculado_em:
      r.fp_calculado_em instanceof Date ? r.fp_calculado_em.toISOString() : ((r.fp_calculado_em as string | null) ?? null),
  };
}

/** Teto de lotes no seletor da ficha (os mais recentes). */
const MAX_LOTES_SELETOR = 200;

/**
 * `filtroLotesDaObra` uma vez por obra e por pedido (`cache()` do React, nunca entre pedidos): a página da ficha o
 * começa antes de a ficha chegar (só lê os vínculos da usina, não os lotes) e `listLotesParaFicha` o acha pronto.
 */
export const escopoLotesDaObraNoPedido = cache(async (obraId: string): Promise<string> =>
  filtroLotesDaObra(await createServerClient(), obraId)
);

/**
 * Lotes de usinagem da OBRA para o seletor "Lote" das fichas FE20/FE22
 * (T-227 S4.8). Mais recentes primeiro; erro de leitura devolve lista vazia.
 */
export async function listLotesParaFicha(
  obraId: string,
  /** Lote que a ficha já tem: entra nas opções mesmo fora dos mais recentes. */
  loteAtualId?: string | null
): Promise<Array<{ id: string; rotulo: string }>> {
  const supabase = await createServerClient();
  // T-250 fatia 3: lotes antigos da obra + lotes novos das usinas que atendem a obra.
  const escopo = await escopoLotesDaObraNoPedido(obraId);
  const { data, error } = await supabase
    .from("lote_usinagem")
    .select("id, ticket, data_usinagem")
    .or(escopo)
    .order("data_usinagem", { ascending: false })
    .limit(MAX_LOTES_SELETOR);
  if (error) {
    logger.warn({ err: error }, "[lote.listLotesParaFicha]");
    return [];
  }
  const linhas = [...(data ?? [])];
  if (loteAtualId && !linhas.some((l) => l.id === loteAtualId)) {
    const { data: atual, error: atualErr } = await supabase
      .from("lote_usinagem")
      .select("id, ticket, data_usinagem")
      .eq("id", loteAtualId)
      .or(escopo)
      .maybeSingle();
    if (atualErr) logger.warn({ err: atualErr, loteAtualId }, "[lote.listLotesParaFicha] atual");
    if (atual) linhas.push(atual);
    // Leitura falhou: placeholder com o id, para o seletor não mostrar "Sem lote" com a ficha ligada.
    else if (atualErr) return [...mapear(linhas), { id: loteAtualId, rotulo: ROTULO_LOTE_ATUAL_INDISPONIVEL }];
  }
  return mapear(linhas);
}

const ROTULO_LOTE_ATUAL_INDISPONIVEL = "Lote atual (não foi possível carregar)";

function mapear(linhas: Array<{ id: unknown; ticket: unknown; data_usinagem: unknown }>): Array<{ id: string; rotulo: string }> {
  return linhas.map((l) => {
    const [a, m, d] = String(l.data_usinagem).split("-");
    return { id: l.id as string, rotulo: `${l.ticket as string} (${d}/${m}/${a})` };
  });
}

/**
 * Atualiza status (e opcionalmente justificativa) de um lote (T-16.x).
 *
 * Pré-condições (validadas no caller — server action — para dar mensagens
 * pt-BR claras antes de chegar no SQL):
 *   - `novoStatus` ∈ LOTE_STATUSES (typeguard já garante no tipo).
 *   - transição `atual → novoStatus` permitida em `LOTE_TRANSICOES`.
 *   - se `exigeJustificativa(atual, novoStatus)`, `justificativa` deve ser
 *     preenchida (não-vazia). Esta query **não** valida isso — confia no
 *     caller. O DB também não impõe (coluna é livre); o gate fica em código.
 *
 * RLS filtra por tenant+obra: update em lote de outro tenant/obra cai
 * na policy `lote_write` (migration 0003 + 0011) e devolve rowCount=0 →
 * traduzido como "não encontrado" (não como "acesso negado", para não vazar
 * existência). O `obra_id` reforça o escopo ativo do cookie (defesa em
 * profundidade).
 *
 * Não troca `status` se o id não existe OU existe mas não é acessível — em
 * ambos os casos retorna `{ error: "não encontrado" }`. O caller não precisa
 * distinguir (o usuário final também não deve — ambos viram "404" na UI).
 *
 * Auditoria: `atualizado_em` é auto mantido por trigger (migration 0003);
 * `criado_por` NÃO é tocado aqui (é quem cadastrou, imutável).
 */
export async function updateLoteStatus(
  id: string,
  obraId: string,
  novoStatus: LoteStatus,
  justificativa: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("lote_usinagem")
    .update({
      status: novoStatus,
      justificativa: justificativa?.trim() ? justificativa.trim() : null,
      // T-61.1 (LWW hardening): escrita ONLINE também carimba
      // client_updated_at (hora do SERVER) — passa a participar da
      // arbitragem LWW da RPC de sync (mig 0023): op offline enfileirada
      // ANTES desta escrita perde como stale. client_op_id não é tocado
      // (identidade de op offline permanece p/ replay idempotente).
      client_updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .or(await filtroLotesDaObra(supabase, obraId))
    .select("id")
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[lote.updateLoteStatus]");
    return { ok: false, error: translatePgError(error) };
  }

  if (!data) {
    // RLS bloqueou OU id inexistente — não distinguir para não vazar.
    return {
      ok: false,
      error: "Lote não encontrado nesta obra.",
    };
  }

  // Saída da usina = liberação (funil control-usina, 2026-08-24). Best-effort:
  // a transição do LOTE já foi persistida — falha aqui não desfaz nada.
  if (novoStatus === "liberado") {
    try {
      const user = await requireUser();
      await dispararSaidaLoteAutomatica(id, obraId, user.id);
    } catch (err) {
      logger.warn({ err, loteId: id }, "[lote.updateLoteStatus] dispararSaidaLoteAutomatica");
    }
  }

  return { ok: true };
}

/**
 * Persiste o resultado do cálculo de FP no lote (T-32).
 *
 * Atualiza `fp_calculado`, `fp_status`, `fp_parametro_limitante` e
 * `fp_calculado_em` (now()). RLS filtra por obra (`obra_id` no WHERE).
 * Defense in depth: o caller (server action) deve chamar `calculaFP` antes
 * e passar apenas os resultados — esta função só persiste.
 *
 * Passar `fp=null` zera o FP (remove cálculo anterior) — usado quando ensaios
 * são removidos e o FP não pode mais ser recalculado.
 *
 * **T-32 (2026-08-09).**
 */
export async function updateLoteFP(
  id: string,
  obraId: string,
  resultado: {
    fp: number | null;
    status: "aprovado" | "aprovado_com_restricao" | "reprovado" | null;
    parametroLimitante: string | null;
  }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();

  // 0180: o fator vive em `lote_usinagem_fp`. Antes de gravar, confirma que o lote é desta obra
  // (o `update` antigo carregava esse filtro no WHERE). Cliente e obra da linha o banco herda do lote.
  const { data: lote, error: loteErr } = await supabase
    .from("lote_usinagem")
    .select("id")
    .eq("id", id)
    .or(await filtroLotesDaObra(supabase, obraId))
    .maybeSingle();
  if (loteErr) {
    logger.warn({ err: loteErr }, "[lote.updateLoteFP] lote");
    return { ok: false, error: translatePgError(loteErr) };
  }
  if (!lote) {
    return { ok: false, error: "Lote não encontrado nesta obra." };
  }

  const { data, error } = await supabase
    .from("lote_usinagem_fp")
    .upsert(
      {
        lote_id: id,
        fp_calculado: resultado.fp,
        fp_status: resultado.status,
        fp_parametro_limitante: resultado.parametroLimitante,
        fp_calculado_em: resultado.fp !== null ? new Date().toISOString() : null,
      },
      { onConflict: "lote_id" }
    )
    .select("lote_id")
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[lote.updateLoteFP]");
    return { ok: false, error: translatePgError(error) };
  }

  // Nenhuma linha devolvida: o banco recusou em silêncio (quem grava precisa também ver relatórios).
  if (!data) {
    return { ok: false, error: "Lote não encontrado nesta obra." };
  }

  return { ok: true };
}

/**
 * Lista aplicações de CBUQ que consumiram este lote (trilha downstream).
 *
 * Implementada em T-28 (lib/trecho/aplicacao/queries.ts): a tabela `aplicacao_cbuq`
 * mig 0016 tem FK `lote_id` (ON DELETE SET NULL). Aqui fazemos apenas SELECT
 * por `lote_id` ordenado por `data_aplicacao DESC`. RLS continua filtradando
 * por tenant+obra no nível da row de `aplicacao_cbuq`.
 *
 * O contrato `LoteAplicacaoVinculada` (definido em 2026-07 como placeholder)
 * manteve-se estável: id/ticket/status/data/quantidade. Como `aplicacao_cbuq`
 * não tem `ticket` próprio, geramos um sintético "AP-<data>-<id curto>" para
 * a coluna ticket (mesma convenção visual do LoteListagem).
 *
 * Análogo a `listLotesByNf(nfId)` em lib/nfe/queries.ts.
 */
export async function listAplicacoesByLote(
  loteId: string
): Promise<LoteAplicacaoVinculada[]> {
  const supabase = await createServerClient();

  // 0197 (DECISÃO-223): uma aplicação pode ter cargas de mais de um lote. O vínculo vem da visão `vw_aplicacao_lote`
  // (uma linha por aplicação e lote, com as toneladas DAQUELE lote), não de `aplicacao_cbuq.lote_id` (lote principal).
  const { data: doLote, error: erroVisao } = await supabase
    .from("vw_aplicacao_lote")
    .select("aplicacao_id, quantidade_t")
    .eq("lote_id", loteId);
  if (erroVisao) {
    logger.warn({ err: erroVisao }, "[lote.listAplicacoesByLote.visao]");
    return [];
  }
  const ids = (doLote ?? []).map((r) => r.aplicacao_id as string);
  if (ids.length === 0) return [];
  const toneladasDoLote = new Map((doLote ?? []).map((r) => [r.aplicacao_id as string, Number(r.quantidade_t ?? 0)]));

  // Quantos lotes cada aplicação tem (para avisar "+N outros lotes").
  const { data: todosLotes, error: erroLotes } = await supabase
    .from("vw_aplicacao_lote")
    .select("aplicacao_id, lote_id")
    .in("aplicacao_id", ids);
  if (erroLotes) logger.warn({ err: erroLotes }, "[lote.listAplicacoesByLote.lotes]");
  const nLotes = new Map<string, number>();
  for (const r of todosLotes ?? []) nLotes.set(r.aplicacao_id as string, (nLotes.get(r.aplicacao_id as string) ?? 0) + 1);

  const { data, error } = await supabase
    .from("aplicacao_cbuq")
    .select("id, data_aplicacao, motivo_aplicacao")
    .in("id", ids)
    .is("excluido_em", null)
    .order("data_aplicacao", { ascending: false })
    .order("criado_em", { ascending: false });

  if (error) {
    logger.warn({ err: error }, "[lote.listAplicacoesByLote]");
    return [];
  }

  return (data ?? []).map((a) => {
    const id = a.id as string;
    const data_aplicacao = a.data_aplicacao as string;
    const motivo = (a.motivo_aplicacao as string) ?? "";
    // Ticket sintético: AP-2026-07-15-abc12345 (data + prefixo do id).
    const shortId = id.slice(0, 8);
    return {
      id,
      ticket: `AP-${data_aplicacao}-${shortId}`,
      status: motivoAplicacaoToBadgeStatusSafe(motivo),
      data_aplicacao,
      // Toneladas DESTE lote (não o total da aplicação) e quantos outros lotes a aplicação tem.
      quantidade_aplicada_t: toneladasDoLote.get(id) ?? 0,
      outros_lotes: Math.max((nLotes.get(id) ?? 1) - 1, 0),
    };
  });
}

/**
 * Coluna `date` como texto "AAAA-MM-DD". A API de dados devolve texto; a conexão direta do dono (postgres.js)
 * devolve `Date` (meia-noite UTC). Quem lê pelos dois caminhos normaliza aqui, na fronteira (Q-01).
 */
function dataComoTexto(v: unknown): string {
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
}

/** Saída → saída de resultado_calc que carrega o desvio de cada ficha (DECISÃO-64). */
const DESVIO_POR_FE = {
  FE20: "tl_delta_projeto",
  FE22: "espessura_desvio_pct",
} as const;

/**
 * Fichas FE20 (teor) e FE22 (espessura) do lote com status que entra na média
 * (DECISÃO-64), com o desvio da própria ficha. RLS filtra tenant/obra. Falha de
 * banco devolve listas vazias (a média vira "não avaliada", sem derrubar a página).
 */
export async function listFichasMediaDoLote(
  loteId: string,
  opcoes?: { comoDono?: { obraId: string } }
): Promise<{ teor: FichaMediaLote[]; espessura: FichaMediaLote[]; leituraFalhou: boolean }> {
  // `comoDono`: só para a etiqueta de situação de quem não vê relatórios (fiscal da usina). A conexão do dono
  // não passa pela RLS; a trava é o lote e a obra que o chamador já provou acessíveis. O resultado nunca sai da
  // camada do servidor: quem chama só repassa a palavra da situação.
  const supabase = opcoes?.comoDono
    ? (createAdminClient() as unknown as Awaited<ReturnType<typeof createServerClient>>)
    : await createServerClient();
  let consulta = supabase
    .from("ficha_en_saio")
    .select("id, codigo_exibicao, fe_code, status, data_coleta, resultado_calc")
    .eq("lote_usinagem_id", loteId);
  if (opcoes?.comoDono) consulta = consulta.eq("obra_id", opcoes.comoDono.obraId);
  const { data, error } = await consulta
    .in("fe_code", Object.keys(DESVIO_POR_FE))
    .in("status", [...MEDIA_LOTE_STATUS_ELEGIVEIS])
    .is("excluido_em", null)
    // Ordem estável: a média usa as 10 mais recentes; sem desempate por id, datas iguais mudariam o corte.
    .order("data_coleta", { ascending: false })
    .order("id", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[lote.listFichasMediaDoLote]");
    return { teor: [], espessura: [], leituraFalhou: true };
  }

  return { ...separarFichasMedia(data ?? []), leituraFalhou: false };
}

type FichasMediaDoLote = { teor: FichaMediaLote[]; espessura: FichaMediaLote[] };

/** Linhas de `ficha_en_saio` (FE20/FE22) → fichas da média, separadas em teor e espessura. Ordem preservada. */
function separarFichasMedia(linhas: readonly Record<string, unknown>[]): FichasMediaDoLote {
  const teor: FichaMediaLote[] = [];
  const espessura: FichaMediaLote[] = [];
  for (const r of linhas) {
    const fe = r.fe_code as keyof typeof DESVIO_POR_FE;
    const calc = (r.resultado_calc as Record<string, unknown> | null) ?? null;
    const bruto = calc?.[DESVIO_POR_FE[fe]];
    const desvio = typeof bruto === "number" && Number.isFinite(bruto) ? bruto : null;
    (fe === "FE20" ? teor : espessura).push({
      fichaId: r.id as string,
      codigo: (r.codigo_exibicao as string) ?? (r.id as string),
      dataColeta: dataComoTexto(r.data_coleta),
      status: r.status as string,
      desvio,
    });
  }
  return { teor, espessura };
}

/**
 * Fichas da média de VÁRIOS lotes numa leitura só (lista de lotes do fiscal da usina, que não vê relatórios).
 * Mesma seleção e mesma ordem de `listFichasMediaDoLote`, pela conexão do dono: a trava é a lista de lotes que o
 * chamador acabou de ler pela RLS e a obra. Só a palavra da situação sai da camada do servidor. Lote sem ficha
 * não aparece no mapa (o chamador trata como "aguardando"). Falha de banco marca `leituraFalhou`.
 */
export async function listFichasMediaDosLotes(
  loteIds: readonly string[],
  obraId: string
): Promise<{ porLote: Map<string, FichasMediaDoLote>; leituraFalhou: boolean }> {
  const supabase = createAdminClient() as unknown as Awaited<ReturnType<typeof createServerClient>>;
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("id, lote_usinagem_id, codigo_exibicao, fe_code, status, data_coleta, resultado_calc")
    .in("lote_usinagem_id", [...loteIds])
    .eq("obra_id", obraId)
    .in("fe_code", Object.keys(DESVIO_POR_FE))
    .in("status", [...MEDIA_LOTE_STATUS_ELEGIVEIS])
    .is("excluido_em", null)
    .order("data_coleta", { ascending: false })
    .order("id", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[lote.listFichasMediaDosLotes]");
    return { porLote: new Map(), leituraFalhou: true };
  }
  const linhasPorLote = new Map<string, Record<string, unknown>[]>();
  for (const r of (data ?? []) as Record<string, unknown>[]) {
    const id = String(r.lote_usinagem_id);
    const l = linhasPorLote.get(id);
    if (l) l.push(r);
    else linhasPorLote.set(id, [r]);
  }
  const porLote = new Map<string, FichasMediaDoLote>();
  for (const [id, linhas] of linhasPorLote) porLote.set(id, separarFichasMedia(linhas));
  return { porLote, leituraFalhou: false };
}

/**
 * Normaliza a row do detalhe — mesmas regras do `normalizeListRow` + campos
 * extras (usina, temperaturas, placa/rodovia/km, atualizado_em, criado_por).
 * Reaproveita `normalizeListRow` para os campos compartilhados com a
 * listagem (DRY — qualquer mudança nos campos base propaga para o detalhe).
 */
function normalizeDetalheRow(row: unknown): LoteDetalhe {
  const base = normalizeListRow(row);
  const r = row as Record<string, unknown>;

  return {
    ...base,
    usina: (r.usina as string | null) ?? null,
    temperatura_mistura:
      r.temperatura_mistura !== null && r.temperatura_mistura !== undefined
        ? Number(r.temperatura_mistura)
        : null,
    temperatura_ambiente:
      r.temperatura_ambiente !== null && r.temperatura_ambiente !== undefined
        ? Number(r.temperatura_ambiente)
        : null,
    umidade_percent:
      r.umidade_percent !== null && r.umidade_percent !== undefined
        ? Number(r.umidade_percent)
        : null,
    linha_usinagem: (r.linha_usinagem as string | null) ?? null,
    placa_caminhao: (r.placa_caminhao as string | null) ?? null,
    rodovia: (r.rodovia as string | null) ?? null,
    km: (r.km as string | null) ?? null,
    // 0180: o fator vem de `getFpDoLote` (tabela própria); aqui fica vazio.
    ...FP_VAZIO,
    // T-32: cenário contratual
    cenario_contratual:
      (r.cenario_contratual as
        | "usinagem_aplicacao"
        | "so_usinagem"
        | "so_aplicacao") ?? "usinagem_aplicacao",
    atualizado_em: (r.atualizado_em as string | null) ?? null,
    criado_por: (r.criado_por as string | null) ?? null,
  };
}

/**
 * Mapeia `motivo_aplicacao` (T-28) → StatusBadgeStatus para o componente
 * `Rastreabilidade` no Detalhe do Lote (T-16). Defensive: motivo inválido
 * (row legada ou insert direto no DB) cai em `rascunho`.
 *
 * Espelha `motivoAplicacaoToBadgeStatus` (lib/trecho/status.ts); duplicado
 * aqui para evitar import circular entre módulos.
 */
function motivoAplicacaoToBadgeStatusSafe(
  motivo: string
): StatusBadgeStatus {
  const VALIDOS: MotivoAplicacao[] = [
    "manutencao_corretiva",
    "conservacao_especial_programada",
    "ampliacao_capacidade",
  ];
  if (VALIDOS.includes(motivo as MotivoAplicacao)) {
    return motivoAplicacaoToBadgeStatus(motivo as MotivoAplicacao);
  }
  return "rascunho";
}
