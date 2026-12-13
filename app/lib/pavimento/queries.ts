import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type {
  PavimentoCamadaTipoRow,
  PavimentoCamadaTipoFormValues,
  PavimentoDimensionamentoListRow,
  PavimentoDimensionamentoDetalheRow,
  PavimentoCamadaDetalheRow,
  PavimentoDimensionamentoFormValues,
  PavimentoCamadaInsertPayload,
} from "./schema";
import type { TrechoInsertPayload } from "@/lib/trecho/schema";


const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — verifique se você tem acesso a esta obra.",
  duplicado: "Já existe um registro com estes dados.",
  padrao: "Falha ao salvar. Tente novamente; se persistir, contate o suporte.",
};

// ----------------------------------------------------------------------------
// Catálogo de tipo de camada
// ----------------------------------------------------------------------------

/** Tipos ativos, para o dropdown do form de dimensionamento. */
export async function listCamadaTipos(): Promise<PavimentoCamadaTipoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("pavimento_camada_tipo")
    .select("id, grupo, nome, ordem, ativo")
    .eq("ativo", true)
    .order("ordem", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[pavimento.listCamadaTipos]");
    return [];
  }
  return (data ?? []) as unknown as PavimentoCamadaTipoRow[];
}

/** Todos os tipos (incl. inativos), para o painel admin. */
export async function listCamadaTiposAdmin(): Promise<PavimentoCamadaTipoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("pavimento_camada_tipo")
    .select("id, grupo, nome, ordem, ativo")
    .order("ordem", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[pavimento.listCamadaTiposAdmin]");
    return [];
  }
  return (data ?? []) as unknown as PavimentoCamadaTipoRow[];
}

export async function createCamadaTipo(
  values: PavimentoCamadaTipoFormValues
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("pavimento_camada_tipo")
    .insert({
      tenant_id: tenantId,
      grupo: values.grupo,
      nome: values.nome,
      ordem: values.ordem,
      ativo: values.ativo,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[pavimento.createCamadaTipo]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: data.id as string };
}

export async function updateCamadaTipo(
  id: string,
  values: PavimentoCamadaTipoFormValues
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("pavimento_camada_tipo")
    .update({
      grupo: values.grupo,
      nome: values.nome,
      ordem: values.ordem,
      ativo: values.ativo,
    })
    .eq("id", id);

  if (error) {
    logger.warn({ err: error }, "[pavimento.updateCamadaTipo]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}

// ----------------------------------------------------------------------------
// Dimensionamento
// ----------------------------------------------------------------------------

interface TrechoEmbed {
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: string;
  pista: string;
  faixa: string;
  latitude: number;
  longitude: number;
}

export async function listDimensionamentos(
  obraId: string
): Promise<PavimentoDimensionamentoListRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("pavimento_dimensionamento")
    .select(
      "id, numero_n, numero_referencia, projetista_nome, ativo, criado_em, trecho:trecho_id(rodovia, km_inicial, km_final, sentido, pista, faixa)"
    )
    .eq("obra_id", obraId)
    .order("criado_em", { ascending: false });

  if (error) {
    logger.warn({ err: error }, "[pavimento.listDimensionamentos]");
    return [];
  }
  const rows = (data ?? []) as unknown as Array<{
    id: string;
    numero_n: number;
    numero_referencia: string;
    projetista_nome: string;
    ativo: boolean;
    criado_em: string;
    trecho: TrechoEmbed | null;
  }>;
  if (rows.length === 0) return [];

  // COUNT de camadas por dimensionamento — evita embed count() do PostgREST
  // (convenção já usada em trecho/periodo/queries.ts listPeriodosMedicao).
  const ids = rows.map((r) => r.id);
  const { data: camadasData, error: camadasErr } = await supabase
    .from("pavimento_camada")
    .select("dimensionamento_id")
    .in("dimensionamento_id", ids);
  if (camadasErr) {
    logger.warn({ err: camadasErr }, "[pavimento.listDimensionamentos.counts]");
  }
  const counts = new Map<string, number>();
  for (const r of camadasData ?? []) {
    const did = (r as { dimensionamento_id: string }).dimensionamento_id;
    counts.set(did, (counts.get(did) ?? 0) + 1);
  }

  return rows.map((r) => ({
    id: r.id,
    numero_n: Number(r.numero_n),
    numero_referencia: r.numero_referencia,
    projetista_nome: r.projetista_nome,
    ativo: r.ativo,
    criado_em: r.criado_em,
    rodovia: r.trecho?.rodovia ?? "",
    km_inicial: r.trecho ? Number(r.trecho.km_inicial) : 0,
    km_final: r.trecho ? Number(r.trecho.km_final) : 0,
    sentido: (r.trecho?.sentido ?? "crescente") as PavimentoDimensionamentoListRow["sentido"],
    pista: (r.trecho?.pista ?? "principal") as PavimentoDimensionamentoListRow["pista"],
    faixa: (r.trecho?.faixa ?? "faixa_a") as PavimentoDimensionamentoListRow["faixa"],
    camadas_count: counts.get(r.id) ?? 0,
  }));
}

export async function getDimensionamentoById(
  id: string
): Promise<PavimentoDimensionamentoDetalheRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("pavimento_dimensionamento")
    .select(
      "id, numero_n, numero_referencia, projetista_nome, observacao, ativo, criado_em, trecho_id, trecho:trecho_id(rodovia, km_inicial, km_final, sentido, pista, faixa, latitude, longitude)"
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[pavimento.getDimensionamentoById]");
    return null;
  }

  const row = data as unknown as {
    id: string;
    numero_n: number;
    numero_referencia: string;
    projetista_nome: string;
    observacao: string | null;
    ativo: boolean;
    criado_em: string;
    trecho_id: string;
    trecho: TrechoEmbed | null;
  };

  const { data: camadasData, error: camadasErr } = await supabase
    .from("pavimento_camada")
    .select("id, tipo_id, espessura_cm, ordem, tipo:tipo_id(nome, grupo)")
    .eq("dimensionamento_id", id)
    .order("ordem", { ascending: true });

  if (camadasErr) {
    logger.warn({ err: camadasErr }, "[pavimento.getDimensionamentoById.camadas]");
  }

  const camadas: PavimentoCamadaDetalheRow[] = (
    (camadasData ?? []) as unknown as Array<{
      id: string;
      tipo_id: string;
      espessura_cm: number;
      ordem: number;
      tipo: { nome: string; grupo: PavimentoCamadaDetalheRow["tipo_grupo"] } | null;
    }>
  ).map((c) => ({
    id: c.id,
    tipo_id: c.tipo_id,
    tipo_nome: c.tipo?.nome ?? "—",
    tipo_grupo: c.tipo?.grupo ?? "estrutura_pavimento",
    espessura_cm: Number(c.espessura_cm),
    ordem: c.ordem,
  }));

  return {
    id: row.id,
    numero_n: Number(row.numero_n),
    numero_referencia: row.numero_referencia,
    projetista_nome: row.projetista_nome,
    observacao: row.observacao,
    ativo: row.ativo,
    criado_em: row.criado_em,
    trecho_id: row.trecho_id,
    rodovia: row.trecho?.rodovia ?? "",
    km_inicial: row.trecho ? Number(row.trecho.km_inicial) : 0,
    km_final: row.trecho ? Number(row.trecho.km_final) : 0,
    sentido: (row.trecho?.sentido ?? "crescente") as PavimentoDimensionamentoDetalheRow["sentido"],
    pista: (row.trecho?.pista ?? "principal") as PavimentoDimensionamentoDetalheRow["pista"],
    faixa: (row.trecho?.faixa ?? "faixa_a") as PavimentoDimensionamentoDetalheRow["faixa"],
    latitude: row.trecho ? Number(row.trecho.latitude) : 0,
    longitude: row.trecho ? Number(row.trecho.longitude) : 0,
    camadas,
  };
}

/**
 * Cria dimensionamento — 3 inserts sequenciais (trecho → dimensionamento →
 * camadas), mesmo padrão de `createEnsaioCampo`/`createAplicacao`.
 */
export async function createDimensionamento(
  obraId: string,
  trechoPayload: TrechoInsertPayload,
  values: PavimentoDimensionamentoFormValues,
  camadas: PavimentoCamadaInsertPayload[]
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

  const { data: dimRow, error: dimErr } = await supabase
    .from("pavimento_dimensionamento")
    .insert({
      tenant_id: tenantId,
      obra_id: obraId,
      trecho_id: trechoRow.id,
      numero_n: values.numero_n,
      numero_referencia: values.numero_referencia,
      projetista_nome: values.projetista_nome,
      observacao: values.observacao ?? null,
      ativo: values.ativo,
      criado_por: user.id,
    })
    .select("id")
    .single();
  if (dimErr || !dimRow?.id) {
    return { error: mensagemErroBanco(dimErr, MSG_ERRO) };
  }

  const camadasError = await insertCamadas(supabase, tenantId, obraId, dimRow.id as string, camadas);
  if (camadasError) {
    return {
      id: dimRow.id as string,
      error: "Dimensionamento criado, mas falha ao salvar as camadas — edite o registro para completar.",
    };
  }

  return { id: dimRow.id as string };
}

/**
 * Atualiza dimensionamento — atualiza a linha `trecho` vinculada, o mestre e
 * substitui (replace-all) as camadas, mesmo padrão de
 * `equipamento.replaceTiposEnsaio`.
 */
export async function updateDimensionamento(
  id: string,
  obraId: string,
  trechoId: string,
  trechoPayload: TrechoInsertPayload,
  values: PavimentoDimensionamentoFormValues,
  camadas: PavimentoCamadaInsertPayload[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { error: trechoErr } = await supabase
    .from("trecho")
    .update(trechoPayload)
    .eq("id", trechoId);
  if (trechoErr) {
    return { ok: false, error: mensagemErroBanco(trechoErr, MSG_ERRO) };
  }

  const { error: dimErr } = await supabase
    .from("pavimento_dimensionamento")
    .update({
      numero_n: values.numero_n,
      numero_referencia: values.numero_referencia,
      projetista_nome: values.projetista_nome,
      observacao: values.observacao ?? null,
      ativo: values.ativo,
    })
    .eq("id", id);
  if (dimErr) {
    return { ok: false, error: mensagemErroBanco(dimErr, MSG_ERRO) };
  }

  await supabase.from("pavimento_camada").delete().eq("dimensionamento_id", id);
  const camadasError = await insertCamadas(supabase, tenantId, obraId, id, camadas);
  if (camadasError) {
    return { ok: false, error: "Dimensionamento atualizado, mas falha ao salvar as camadas. Tente novamente." };
  }

  return { ok: true };
}

async function insertCamadas(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  tenantId: string,
  obraId: string,
  dimensionamentoId: string,
  camadas: PavimentoCamadaInsertPayload[]
): Promise<boolean> {
  if (camadas.length === 0) return false;
  const rows = camadas.map((c) => ({
    tenant_id: tenantId,
    obra_id: obraId,
    dimensionamento_id: dimensionamentoId,
    tipo_id: c.tipo_id,
    espessura_cm: c.espessura_cm,
    ordem: c.ordem,
  }));
  const { error } = await supabase.from("pavimento_camada").insert(rows);
  if (error) {
    logger.warn({ err: error }, "[pavimento.insertCamadas]");
    return true;
  }
  return false;
}
