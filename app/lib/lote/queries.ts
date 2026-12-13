import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { isLoteStatus, type LoteStatus } from "./status";
import type { LoteListRow } from "./schema";
import { LISTAGEM_PAGE_SIZE, rangeForPage } from "@/lib/domain/pagination";
import { calcularUsinagemKpis, type UsinagemKpis } from "@/lib/domain/usinagem";
import { formatPercentVariavel } from "@/lib/domain/format";
import { normalizeListRow } from "./_shared";
import { filtroLotesDaObra } from "./escopo";

/**
 * Núcleo de Lote de Usinagem (T-15 / T-O0): listagem, KPIs, criação e selects.
 *
 * Fica na raiz do módulo, como `lib/tarefa/queries.ts` faz depois da fatia 2.
 * Os sub-domínios saíram daqui na fatia 5 do T-53: `detalhe/` (T-16),
 * `saida/` (funil control-usina) e `qr/` (T-66, consulta por ticket).
 *
 * Todas exigem `requireUser` + `requireActiveObra` no caller (layout já
 * garantiu para rotas `(operacao)`, mas chamadas externas devem reforçar).
 *
 * RLS filtra por tenant+obra automaticamente: o JWT leva `tenant_id` e o
 * `current_tenant_id()` no Postgres + a policy `lote_select`/`lote_write`
 * (migration 0003 + 0011) validam acesso. O `obra_id` é filtrado
 * explicitamente aqui (escopo ativo do cookie).
 *
 * **Atenção:** `projeto_dosagem` PERMANECE escopada por `project_id`
 * (catálogo de dosagem é por concessão, não por obra — decisão T-O0).
 * Por isso `listProjetosDosagem` recebe `projetoId`, não `obraId`.
 */

/** Interface mínima para opções de <select> (dosagem, NF, usina). */
export interface SelectOption {
  id: string;
  nome: string;
  codigo?: string | null;
}

export interface ListLotesParams {
  page?: number;
  status?: LoteStatus;
}

export interface ListLotesResult {
  rows: LoteListRow[];
  total: number;
}

/**
 * Lista lotes de usinagem da obra ativa com joins de projeto_dosagem +
 * nota_fiscal. Ordenado por data_usinagem DESC + ticket DESC.
 *
 * T-64: paginação server-side via `.range()` (page size 50) + filtro de
 * status movido para query param (antes era client-side em memória — com
 * paginação, filtrar só a página atual esconderia registros de outras
 * páginas). `total` vem de `{count:'exact'}` para a UI de paginação.
 *
 * **`params.page` é opt-in**: só pagina quando o caller passa explicitamente
 * (tela `/lotes`). Sem `page`, busca tudo (comportamento anterior) —
 * `lib/pendencia/queries.ts` precisa do dataset completo para cruzar
 * lote↔ensaio↔NF, paginar essa chamada quebraria a amarração silenciosamente.
 *
 * Retorna `{rows:[], total:0}` em caso de erro (server loga warning) —
 * nunca lança para o cliente, que simplesmente vê uma lista vazia.
 */
export async function listLotes(
  obraId: string,
  params: ListLotesParams = {}
): Promise<ListLotesResult> {
  const supabase = await createServerClient();

  let query = supabase
    .from("lote_usinagem")
    .select(
      `
      id, ticket, data_usinagem, quantidade_usinada_t, status,
      teor_ligante_aferido, teor_rap_aferido,
      dosagem_id,
      dosagem:projeto_dosagem(numero, tipo_ligante, teor_ligante_alvo),
      nfe_id, nf:nota_fiscal(numero),
      pilha_id, pilha:estoque_pilha(nome),
      observacao, criado_em,
      codigo, usina, fechado_em
      `,
      { count: "exact" }
    )
    // T-250 fatia 3: lotes antigos da obra + lotes novos das usinas que atendem a obra.
    .or(await filtroLotesDaObra(supabase, obraId));

  if (params.status) {
    query = query.eq("status", params.status);
  }

  query = query
    .order("data_usinagem", { ascending: false })
    .order("ticket", { ascending: false });

  if (params.page !== undefined) {
    const { from, to } = rangeForPage(params.page, LISTAGEM_PAGE_SIZE);
    query = query.range(from, to);
  }

  const { data, error, count } = await query;

  if (error) {
    logger.warn({ err: error }, "[lote.listLotes]");
    return { rows: [], total: 0 };
  }

  return { rows: (data ?? []).map((row) => normalizeListRow(row)), total: count ?? 0 };
}

/**
 * KPIs de usinagem da obra ativa (T-108): taxa de reprovação de lotes +
 * desvio médio de teor (PDF ENG PAV §2.7/§1.6).
 *
 * Busca só as 3 colunas necessárias (status + teor aferido + teor alvo via
 * join) — o cálculo em si é `calcularUsinagemKpis`, função pura testada
 * isoladamente em `lib/domain/usinagem/kpis.ts`.
 *
 * Retorna KPIs zerados (não lança) em caso de erro de comunicação — mesma
 * postura de `listPilhas`/`calcularTaxaContaminacao`.
 */
export async function getUsinagemKpis(obraId: string): Promise<UsinagemKpis> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("lote_usinagem")
    .select(
      "status, teor_ligante_aferido, dosagem:projeto_dosagem(teor_ligante_alvo)"
    )
    // T-250 fatia 4a: inclui o lote novo das usinas que atendem a obra.
    .or(await filtroLotesDaObra(supabase, obraId));

  if (error) {
    logger.warn({ err: error }, "[lote.getUsinagemKpis]");
    return calcularUsinagemKpis([]);
  }

  const rows = (data ?? []) as unknown as {
    status: string;
    teor_ligante_aferido: number | null;
    dosagem: { teor_ligante_alvo: number } | null;
  }[];

  return calcularUsinagemKpis(
    rows.map((r) => ({
      status: isLoteStatus(r.status) ? r.status : "rascunho",
      teor_ligante_aferido:
        r.teor_ligante_aferido !== null && r.teor_ligante_aferido !== undefined
          ? Number(r.teor_ligante_aferido)
          : null,
      teor_ligante_alvo:
        r.dosagem?.teor_ligante_alvo !== undefined &&
        r.dosagem?.teor_ligante_alvo !== null
          ? Number(r.dosagem.teor_ligante_alvo)
          : null,
    }))
  );
}

/**
 * Lista projetos de dosagem ativos da concessão pai (catálogo por projeto).
 * Usado pelo <select> "Dosagem" no form de cadastro de lote.
 *
 * **Atenção:** `projeto_dosagem` PERMANECE com `project_id` (T-O0) — o
 * catálogo de receitas vive no nível da concessão. O caller precisa passar
 * `projetoId` (obtido via `getActiveObraContext()` ou JOIN em `obra`).
 */
export async function listProjetosDosagem(
  projetoId: string
): Promise<SelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("projeto_dosagem")
    .select("id, numero, tipo_ligante, teor_ligante_alvo")
    .eq("project_id", projetoId)
    .eq("ativo", true)
    .order("numero", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[lote.listProjetosDosagem]");
    return [];
  }
  // `nome` é composto: "PD-001 · CAP 50/70 (5,0%)" — facilita seleção.
  return (data ?? []).map((p) => ({
    id: p.id,
    nome: `${p.numero} · ${p.tipo_ligante} (${formatPercentVariavel(p.teor_ligante_alvo)})`,
    codigo: p.numero,
  }));
}

/**
 * Lista NFs da obra ativa para o <select> "NF-e origem" no form de lote.
 * (Vincula o lote à NF que originou o ligante — elo inicial da cadeia de
 * rastreabilidade, fechado em T-13 via coluna `lote_usinagem.nfe_id`.)
 *
 * Filtra por status !== 'rascunho' (NF em rascunho ainda não é um documento
 * confirmado; não deve ser vinculada a lote de produção).
 */
export async function listNfsForLoteSelect(
  obraId: string
): Promise<SelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("nota_fiscal")
    .select("id, numero")
    .eq("obra_id", obraId)
    .neq("status", "rascunho")
    .order("data_nf", { ascending: false })
    .order("numero", { ascending: false });

  if (error) {
    logger.warn({ err: error }, "[lote.listNfsForLoteSelect]");
    return [];
  }
  return (data ?? []).map((n) => ({ id: n.id, nome: n.numero }));
}

