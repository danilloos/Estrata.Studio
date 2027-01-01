import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { LISTAGEM_PAGE_SIZE, rangeForPage } from "@/lib/domain/pagination";
import type { GeoCaptura } from "@/lib/hooks/useGeoCaptura";
import { buildGeoAuditPayload } from "@/lib/domain/geo_audit";
import type { TrechoInsertPayload } from "@/lib/trecho/schema";
import type {
  FresagemInsertPayload,
  FresagemRow,
  FresagemDetail,
  FresagemUpdateValues,
} from "./schema";
import { listEquipamentos } from "@/lib/equipamento/queries";
import { buscarMassas } from "@/lib/fresado/massa";
import { colunasDaMedida, quantidadeDaLinha } from "@/lib/fresado/medida";


const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — verifique se você tem acesso a esta obra.",
  checagem: "O banco recusou a fresagem: a pilha de destino ou o registro pode ter sido cancelado. Atualize a página.",
  padrao: "Falha ao salvar a fresagem. Tente novamente; se persistir, contate o suporte.",
};

/**
 * Cria registro de fresagem — 2 inserts sequenciais (trecho → fresagem),
 * mesmo padrão de `createDimensionamento`/`createEnsaioCampo`/`createAplicacao`.
 */
export async function createFresagem(
  obraId: string,
  trechoPayload: TrechoInsertPayload,
  values: FresagemInsertPayload,
  geo: GeoCaptura | null
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data: trechoRow, error: trechoErr } = await supabase
    .from("trecho")
    .insert({ tenant_id: tenantId, criado_por: user.id, ...trechoPayload })
    .select("id")
    .single();
  if (trechoErr || !trechoRow?.id) {
    return { error: mensagemErroBanco(trechoErr, MSG_ERRO) };
  }

  const { data: fresagemRow, error: fresagemErr } = await supabase
    .from("fresagem_registro")
    .insert({
      tenant_id: tenantId,
      criado_por: user.id,
      trecho_id: trechoRow.id,
      empreiteira_id: values.empreiteira_id,
      equipamento_id: values.equipamento_id,
      patio_id: values.patio_id,
      usina_id: values.usina_id,
      data: values.data,
      hora: values.hora,
      medida: values.medida,
      massa_t: values.massa_t,
      volume_m3: values.volume_m3,
      largura_m: values.largura_m,
      placa_caminhao: values.placa_caminhao,
      observacao: values.observacao,
      obra_id: obraId,
      ...buildGeoAuditPayload(geo),
    })
    .select("id")
    .single();
  if (fresagemErr || !fresagemRow?.id) {
    return { error: mensagemErroBanco(fresagemErr, MSG_ERRO) };
  }

  return { id: fresagemRow.id as string };
}

/**
 * Lista fresagens da obra ativa — join client-side de trecho + empreiteira +
 * equipamento + pátio (mesma estratégia 2-3 queries + Map de `listPilhas`).
 */
export async function listFresagens(
  obraId: string,
  params: { page?: number } = {}
): Promise<{ rows: FresagemRow[]; total: number }> {
  const supabase = await createServerClient();

  // T-49: paginação server-side no padrão de `listLotes`. `fresagem_registro`
  // é transacional (1 linha por operação de fresa), então era das que mais
  // cresciam sem teto. As queries de hidratação abaixo pegam carona: como
  // partem dos ids da página, passam a ser `in(...)` de no máximo
  // LISTAGEM_PAGE_SIZE elementos em vez da obra inteira.
  let query = supabase
    .from("fresagem_registro")
    .select(
      "id, data, hora, medida, massa_t, volume_m3, cancelado_em, largura_m, placa_caminhao, criado_em, trecho_id, empreiteira_id, equipamento_id, patio_id, usina_id",
      { count: "exact" }
    )
    .eq("obra_id", obraId)
    .order("data", { ascending: false });

  if (params.page !== undefined) {
    const { from, to } = rangeForPage(params.page, LISTAGEM_PAGE_SIZE);
    query = query.range(from, to);
  }

  const { data: rows, error, count } = await query;

  if (error || !rows) {
    if (error) logger.warn({ err: error }, "[fresagem.listFresagens]");
    return { rows: [], total: 0 };
  }
  if (rows.length === 0) return { rows: [], total: count ?? 0 };

  const trechoIds = [...new Set(rows.map((r) => r.trecho_id))] as string[];
  const empreiteiraIds = [...new Set(rows.map((r) => r.empreiteira_id))] as string[];
  const equipamentoIds = [...new Set(rows.map((r) => r.equipamento_id))] as string[];
  const patioIds = [...new Set(rows.map((r) => r.patio_id).filter(Boolean))] as string[];
  const usinaIds = [...new Set(rows.map((r) => r.usina_id).filter(Boolean))] as string[];

  const [{ data: trechos }, { data: empreiteiras }, { data: equipamentos }, { data: patios }, { data: usinas }, massas] =
    await Promise.all([
      supabase.from("trecho").select("id, rodovia, km_inicial, km_final").in("id", trechoIds),
      supabase.from("empreiteira").select("id, nome").in("id", empreiteiraIds),
      supabase.from("equipamento").select("id, codigo").in("id", equipamentoIds),
      patioIds.length > 0
        ? supabase.from("estoque_pilha").select("id, nome").in("id", patioIds)
        : Promise.resolve({ data: [] as { id: string; nome: string }[] }),
      usinaIds.length > 0
        ? supabase.from("usina").select("id, nome").in("id", usinaIds)
        : Promise.resolve({ data: [] as { id: string; nome: string }[] }),
      buscarMassas(supabase, "fresagem", rows.map((r) => r.id as string)),
    ]);

  const trechoMap = new Map((trechos ?? []).map((t) => [t.id as string, t]));
  const empreiteiraMap = new Map((empreiteiras ?? []).map((e) => [e.id as string, e.nome as string]));
  const equipamentoMap = new Map((equipamentos ?? []).map((e) => [e.id as string, e.codigo as string]));
  const patioMap = new Map((patios ?? []).map((p) => [p.id as string, p.nome as string]));
  const usinaMap = new Map((usinas ?? []).map((u) => [u.id as string, u.nome as string]));

  const mapped = rows.map((r) => {
    const trecho = trechoMap.get(r.trecho_id as string) as
      | { rodovia: string; km_inicial: number; km_final: number }
      | undefined;
    const destinoNome = r.patio_id
      ? (patioMap.get(r.patio_id as string) ?? "—")
      : `${usinaMap.get(r.usina_id as string) ?? "—"} (direto)`;
    return {
      id: r.id as string,
      data: r.data as string,
      hora: (r.hora as string | null) ?? null,
      rodovia: trecho?.rodovia ?? "—",
      km_inicial: Number(trecho?.km_inicial ?? 0),
      km_final: Number(trecho?.km_final ?? 0),
      empreiteira_nome: empreiteiraMap.get(r.empreiteira_id as string) ?? "—",
      equipamento_codigo: equipamentoMap.get(r.equipamento_id as string) ?? "—",
      destino_nome: destinoNome,
      ...quantidadeDaLinha(r),
      massa: massas.get(r.id as string) ?? null,
      cancelado_em: r.cancelado_em as string | null,
      largura_m: Number(r.largura_m),
      placa_caminhao: r.placa_caminhao as string,
      criado_em: r.criado_em as string,
    };
  });

  return { rows: mapped, total: count ?? mapped.length };
}

/** Detalhe de uma fresagem (T-fresagem detalhe). */
export async function getFresagemById(id: string, obraId: string): Promise<FresagemDetail | null> {
  const supabase = await createServerClient();

  const { data: row, error } = await supabase
    .from("fresagem_registro")
    .select(
      "id, data, hora, medida, massa_t, volume_m3, cancelado_em, cancelamento_motivo, largura_m, placa_caminhao, observacao, criado_em, atualizado_em, criado_por, trecho_id, empreiteira_id, equipamento_id, patio_id, usina_id"
    )
    .eq("id", id)
    .eq("obra_id", obraId)
    .maybeSingle();

  if (error || !row) {
    if (error) logger.warn({ err: error }, "[fresagem.getFresagemById]");
    return null;
  }

  const [{ data: trecho }, { data: empreiteira }, { data: equipamento }, { data: destino }, { data: criador }, massas] =
    await Promise.all([
      supabase
        .from("trecho")
        .select("rodovia, km_inicial, km_final, sentido, pista, faixa, latitude, longitude")
        .eq("id", row.trecho_id)
        .maybeSingle(),
      supabase.from("empreiteira").select("nome").eq("id", row.empreiteira_id).maybeSingle(),
      supabase.from("equipamento").select("codigo").eq("id", row.equipamento_id).maybeSingle(),
      row.patio_id
        ? supabase.from("estoque_pilha").select("nome").eq("id", row.patio_id).maybeSingle()
        : supabase.from("usina").select("nome").eq("id", row.usina_id).maybeSingle(),
      row.criado_por
        ? supabase.from("app_user").select("nome").eq("id", row.criado_por).maybeSingle()
        : Promise.resolve({ data: null }),
      buscarMassas(supabase, "fresagem", [id]),
    ]);

  const destinoNome = row.patio_id
    ? ((destino?.nome as string) ?? "—")
    : `${(destino?.nome as string) ?? "—"} (direto)`;

  return {
    id: row.id as string,
    data: row.data as string,
    hora: (row.hora as string | null) ?? null,
    rodovia: (trecho?.rodovia as string) ?? "—",
    km_inicial: Number(trecho?.km_inicial ?? 0),
    km_final: Number(trecho?.km_final ?? 0),
    sentido: (trecho?.sentido as string) ?? "—",
    pista: (trecho?.pista as string) ?? "—",
    faixa: (trecho?.faixa as string) ?? "—",
    latitude: Number(trecho?.latitude ?? 0),
    longitude: Number(trecho?.longitude ?? 0),
    empreiteira_id: row.empreiteira_id as string,
    empreiteira_nome: (empreiteira?.nome as string) ?? "—",
    equipamento_id: row.equipamento_id as string,
    equipamento_codigo: (equipamento?.codigo as string) ?? "—",
    patio_id: row.patio_id as string | null,
    usina_id: row.usina_id as string | null,
    destino_nome: destinoNome,
    ...quantidadeDaLinha(row),
    massa: massas.get(id) ?? null,
    cancelado_em: row.cancelado_em as string | null,
    cancelamento_motivo: row.cancelamento_motivo as string | null,
    largura_m: Number(row.largura_m),
    placa_caminhao: row.placa_caminhao as string,
    observacao: row.observacao as string | null,
    trecho_id: row.trecho_id as string,
    criado_por: row.criado_por as string | null,
    criado_por_nome: (criador?.nome as string) ?? null,
    criado_em: row.criado_em as string,
    atualizado_em: row.atualizado_em as string,
  };
}

/**
 * Atualiza campos operacionais de uma fresagem (quantidade/largura/placa/
 * observação) — habilita o ciclo edição→auditoria→restauro (infra 0037).
 */
export async function updateFresagem(
  id: string,
  obraId: string,
  values: FresagemUpdateValues,
  geo: GeoCaptura | null
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();

  const { error } = await supabase
    .from("fresagem_registro")
    .update({
      ...colunasDaMedida(values.medida, values.quantidade),
      largura_m: values.largura_m,
      placa_caminhao: values.placa_caminhao,
      observacao: values.observacao ?? null,
      ...buildGeoAuditPayload(geo),
    })
    .eq("id", id)
    .eq("obra_id", obraId);

  if (error) {
    logger.warn({ err: error }, "[fresagem.updateFresagem]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}

/** Equipamentos ativos para o `<select>` do form de fresagem. */
export async function listEquipamentosForSelect(): Promise<{ id: string; nome: string }[]> {
  const equipamentos = await listEquipamentos();
  return equipamentos
    .filter((e) => e.ativo)
    .map((e) => ({ id: e.id, nome: `${e.codigo} — ${e.descricao}` }));
}
