import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { createPontoColeta } from "@/lib/jazida/queries";
import { calcularPontosSatelite } from "./geo";
import type {
  AmostraInsertPayload,
  AmostraRow,
  DescarteFormValues,
  JazidaMalhaRow,
  MalhaFormValues,
} from "./schema";
import { hojeLocal } from "@/lib/domain/format";

/**
 * Queries da malha de investigação Etapa 2 + amostras (T-126). Tenant-wide
 * como o resto do domínio jazida — RLS member-wide (mig 0073).
 */

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado.",
  duplicado: "Já existe um registro com este código.",
  checagem: "Valor inválido para um dos campos.",
  padrao: "Falha ao salvar. Tente novamente; se persistir, contate o suporte.",
};

// ---------------------------------------------------------------------------
// Malha
// ---------------------------------------------------------------------------

export async function listMalhasByJazida(jazidaId: string): Promise<JazidaMalhaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida_malha")
    .select("id, jazida_id, raio_m, observacao")
    .eq("jazida_id", jazidaId)
    .is("excluido_em", null)
    .order("criado_em", { ascending: false });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida_amostragem.listMalhasByJazida]");
    return [];
  }
  return data as unknown as JazidaMalhaRow[];
}

/**
 * Cria a malha + os 5 poços (centro + 4 satélites cardinais) — sequencial,
 * não `Promise.all`: cada `createPontoColeta` gera um código único
 * (`{codigo_base}-CENTRO`/`-N`/`-S`/`-E`/`-W`) e reusa a mesma query do
 * cadastro manual (`lib/jazida/queries.ts`), sem duplicar a regra de
 * inserção. Falha parcial (ex.: 3º satélite falha) deixa a malha e os
 * pontos já criados no banco — não há rollback client-side; o usuário vê o
 * erro e completa manualmente os que faltaram (mesmo espírito de outras
 * operações multi-insert do projeto, sem RPC atômica aqui porque não é
 * fluxo offline-crítico como o T-125).
 */
export async function createMalhaComPontos(
  values: MalhaFormValues
): Promise<{ malhaId?: string; pontoIds?: string[]; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { error: "Tenant não resolvido para o usuário." };

  const { data: malha, error: malhaError } = await supabase
    .from("jazida_malha")
    .insert({
      tenant_id: tenantId,
      jazida_id: values.jazida_id,
      raio_m: values.raio_m,
      observacao: values.observacao ?? null,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (malhaError || !malha) {
    logger.warn({ err: malhaError }, "[jazida_amostragem.createMalhaComPontos.malha]");
    return { error: mensagemErroBanco(malhaError, MSG_ERRO) };
  }
  const malhaId = (malha as { id: string }).id;

  const dataColeta = values.data_coleta ?? hojeLocal();
  const basePontoPayload = {
    jazida_id: values.jazida_id,
    data_coleta: dataColeta,
    etapa: "etapa_2" as const,
    campanha: values.campanha ?? null,
    tipo_ponto: "poço" as const,
    profundidade_m: null,
    nivel_agua_m: null,
    observacao: null,
  };

  const pontoIds: string[] = [];

  const centro = await createPontoColeta(
    {
      ...basePontoPayload,
      codigo: `${values.codigo_base}-CENTRO`,
      latitude: values.latitude,
      longitude: values.longitude,
      geom: { type: "Point", coordinates: [values.longitude, values.latitude] },
      malha_id: malhaId,
      papel_malha: "centro",
    },
    null
  );
  if (centro.error || !centro.id) {
    return { malhaId, pontoIds, error: centro.error ?? "Falha ao criar o poço central." };
  }
  pontoIds.push(centro.id);

  const satelites = calcularPontosSatelite(values.latitude, values.longitude, values.raio_m);
  for (const s of satelites) {
    const result = await createPontoColeta(
      {
        ...basePontoPayload,
        codigo: `${values.codigo_base}-${s.papel}`,
        latitude: s.latitude,
        longitude: s.longitude,
        geom: { type: "Point", coordinates: [s.longitude, s.latitude] },
        malha_id: malhaId,
        papel_malha: s.papel,
      },
      null
    );
    if (result.error || !result.id) {
      return {
        malhaId,
        pontoIds,
        error: `Poço ${s.papel} falhou: ${result.error ?? "erro desconhecido"}. Os demais foram salvos.`,
      };
    }
    pontoIds.push(result.id);
  }

  return { malhaId, pontoIds };
}

// ---------------------------------------------------------------------------
// Amostra
// ---------------------------------------------------------------------------

const AMOSTRA_COLS =
  "id, ponto_coleta_camada_id, codigo, massa_kg, numero_lacre, finalidade, status, data_coleta, data_descarte, motivo_descarte, observacao";

/**
 * Todas as amostras da jazida, agregadas em 3 queries em lote (não N+1):
 * ids de ponto → ids de camada → amostras dessas camadas. Mesmo princípio
 * do T-113 (batch em vez de 1 query por linha).
 */
export async function listAmostrasByJazida(jazidaId: string): Promise<AmostraRow[]> {
  const supabase = await createServerClient();

  const { data: pontos } = await supabase
    .from("ponto_coleta")
    .select("id")
    .eq("jazida_id", jazidaId)
    .is("excluido_em", null);
  const pontoIds = ((pontos ?? []) as { id: string }[]).map((p) => p.id);
  if (pontoIds.length === 0) return [];

  const { data: camadas } = await supabase
    .from("ponto_coleta_camada")
    .select("id")
    .in("ponto_coleta_id", pontoIds)
    .is("excluido_em", null);
  const camadaIds = ((camadas ?? []) as { id: string }[]).map((c) => c.id);
  if (camadaIds.length === 0) return [];

  const { data: amostras, error } = await supabase
    .from("amostra")
    .select(AMOSTRA_COLS)
    .in("ponto_coleta_camada_id", camadaIds)
    .is("excluido_em", null)
    .order("codigo", { ascending: true });

  if (error || !amostras) {
    if (error) logger.warn({ err: error }, "[jazida_amostragem.listAmostrasByJazida]");
    return [];
  }
  return amostras as unknown as AmostraRow[];
}

export async function createAmostra(
  payload: AmostraInsertPayload
): Promise<{ id?: string; codigo?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { error: "Tenant não resolvido para o usuário." };

  const { data, error } = await supabase
    .from("amostra")
    .insert({
      ...payload,
      tenant_id: tenantId,
      data_coleta: payload.data_coleta ?? hojeLocal(),
      criado_por: user.id,
    })
    .select("id, codigo")
    .single();

  if (error) {
    logger.warn({ err: error }, "[jazida_amostragem.createAmostra]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  const row = data as { id: string; codigo: string };
  return { id: row.id, codigo: row.codigo };
}

export interface AmostraDeJazida extends Pick<AmostraRow, "id" | "codigo" | "massa_kg" | "numero_lacre" | "finalidade" | "data_coleta"> {
  jazidaId: string;
  jazida: string;
  ponto: string;
}

/** Uma amostra com a jazida e o ponto de onde saiu: etiqueta e QR. Alheia, excluída, inexistente ou erro de leitura: `null`. */
export async function lerAmostraDeJazida(id: string): Promise<AmostraDeJazida | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("amostra")
    .select("id, codigo, massa_kg, numero_lacre, finalidade, data_coleta, ponto_coleta_camada(ponto_coleta(codigo, jazida_id, jazida(nome_curto)))")
    .eq("id", id)
    .is("excluido_em", null)
    .maybeSingle();
  if (error) logger.warn({ err: error }, "[jazida_amostragem.lerAmostraDeJazida]");
  if (!data) return null;
  const { ponto_coleta_camada, ...amostra } = data as unknown as Omit<AmostraDeJazida, "jazidaId" | "jazida" | "ponto"> & {
    ponto_coleta_camada: { ponto_coleta: { codigo: string; jazida_id: string; jazida: { nome_curto: string } | null } | null } | null;
  };
  const ponto = ponto_coleta_camada?.ponto_coleta;
  if (!ponto) return null;
  return { ...amostra, jazidaId: ponto.jazida_id, jazida: ponto.jazida?.nome_curto ?? "Jazida", ponto: ponto.codigo };
}

export interface AmostraSelectOption {
  id: string;
  nome: string;
  codigo?: string | null;
}

/**
 * T-127: opções pra ref_tipo='amostra' em EnsaioFormPanel. Tenant-wide como
 * o resto do módulo. Só amostras guardadas (data_descarte null) e não
 * excluídas — ensaio contra amostra descartada não alimenta a ponte.
 * Label traz jazida porque o código AM-###### não diz de onde veio.
 */
export async function listAmostrasForEnsaioSelect(): Promise<AmostraSelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("amostra")
    .select("id, codigo, ponto_coleta_camada(ponto_coleta(codigo, jazida(nome_curto)))")
    .is("data_descarte", null)
    .is("excluido_em", null)
    .order("codigo", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida_amostragem.listAmostrasForEnsaioSelect]");
    return [];
  }
  type Row = {
    id: string;
    codigo: string;
    ponto_coleta_camada: {
      ponto_coleta: { codigo: string; jazida: { nome_curto: string } | null } | null;
    } | null;
  };
  return (data as unknown as Row[]).map((r) => {
    const ponto = r.ponto_coleta_camada?.ponto_coleta ?? null;
    // O form renderiza `${codigo} · ${nome}` — nome prioriza a jazida; sem
    // join resolvido, cai no código do ponto (nunca vazio demais).
    const nome = ponto?.jazida?.nome_curto ?? ponto?.codigo ?? "Amostra";
    return {
      id: r.id,
      nome,
      codigo: r.codigo,
    };
  });
}

/**
 * Descarte é a ÚNICA transição de status (guardada → descartada) — não há
 * caminho de volta na UI (mesmo critério de outras ações irreversíveis do
 * projeto: exige data + motivo, nunca implícito).
 */
export async function descartarAmostra(
  values: DescarteFormValues
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const { error } = await supabase
    .from("amostra")
    .update({
      status: "descartada",
      data_descarte: values.data_descarte,
      motivo_descarte: values.motivo_descarte,
      atualizado_em: new Date().toISOString(),
    })
    .eq("id", values.amostra_id);

  if (error) {
    logger.warn({ err: error }, "[jazida_amostragem.descartarAmostra]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}
