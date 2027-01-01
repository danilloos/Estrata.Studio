import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type { GeoCaptura } from "@/lib/hooks/useGeoCaptura";
import { buildGeoAuditPayload } from "@/lib/domain/geo_audit";
import type {
  JazidaDetalheRow,
  JazidaInsertPayload,
  JazidaListRow,
  JazidaOption,
  EstudoJazidaRow,
  PontoColetaCamadaInput,
  PontoColetaCamadaRow,
  PontoColetaInsertPayload,
  PontoColetaRow,
  PontoFotoRow,
  JazidaTipo,
  PontoColetaMapa,
} from "./schema";
import type { PontoColetaCreatePayload } from "@/lib/offline/protocol";

/**
 * Queries de Jazidas/Pedreiras (Fase 5). Tenant-scoped — RLS resolve o
 * isolamento (`current_tenant_id()`); queries não filtram obra/projeto.
 */


const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — só admin do tenant pode cadastrar/editar jazidas.",
  duplicado: "Já existe uma jazida com este código.",
  padrao: "Falha ao salvar a jazida. Tente novamente; se persistir, contate o suporte.",
};

// ---------------------------------------------------------------------------
// Jazida — CRUD
// ---------------------------------------------------------------------------

export async function listJazidas(): Promise<JazidaListRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida")
    .select(
      "id, codigo, nome_curto, tipo, municipio, uf, km_ref, latitude, longitude, volume_aproveitavel_m3, confianca_localizacao, ativo"
    )
    .eq("ativo", true)
    .order("codigo", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida.listJazidas]");
    return [];
  }
  return (data ?? []) as unknown as JazidaListRow[];
}

export async function listJazidasForSelect(): Promise<JazidaOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida")
    .select("id, codigo, nome_curto, tipo")
    .eq("ativo", true)
    .order("codigo", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida.listJazidasForSelect]");
    return [];
  }
  return (data ?? []) as unknown as JazidaOption[];
}

export async function getJazidaById(id: string): Promise<JazidaDetalheRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida")
    .select(
      `id, codigo, nome_curto, variacoes, tipo, municipio, uf, rodovia, km_ref, sentido,
       latitude, longitude, confianca_localizacao, fonte_coordenada,
       proprietario_id, fornecedor(nome), licenca_ambiental_numero, licenca_ambiental_validade,
       volume_aproveitavel_m3, distancia_referencia_km, uso_previsto, ativo, criado_em, cancelado_em, cancelamento_motivo`
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida.getJazidaById]");
    return null;
  }
  const row = data as Record<string, unknown>;
  const fornecedor = row.fornecedor as { nome: string } | null;
  return {
    ...(row as unknown as JazidaDetalheRow),
    proprietario_nome: fornecedor?.nome ?? null,
  };
}

export async function createJazida(
  payload: JazidaInsertPayload,
  geo: GeoCaptura | null
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return {
      error:
        "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.",
    };
  }

  const { data, error } = await supabase
    .from("jazida")
    .insert({
      tenant_id: tenantId,
      criado_por: user.id,
      ...payload,
      ...buildGeoAuditPayload(geo),
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[jazida.createJazida]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: data.id as string };
}

export async function updateJazida(
  id: string,
  payload: JazidaInsertPayload,
  geo: GeoCaptura | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const { data, error } = await supabase
    .from("jazida")
    .update({ ...payload, ...buildGeoAuditPayload(geo) })
    .eq("id", id)
    .select("id");

  // Sem acesso, o banco não muda a linha e também não devolve erro.
  if (error || !data?.length) {
    logger.warn({ err: error }, "[jazida.updateJazida]");
    return { ok: false, error: error ? mensagemErroBanco(error, MSG_ERRO) : MSG_ERRO.rls! };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Pontos de coleta — master-detail (pontos → camadas + fotos)
// ---------------------------------------------------------------------------

export async function listPontosByJazida(jazidaId: string): Promise<PontoColetaRow[]> {
  const supabase = await createServerClient();

  const { data: pontos, error } = await supabase
    .from("ponto_coleta")
    .select(
      `id, jazida_id, codigo, data_coleta, etapa, campanha, tipo_ponto,
       latitude, longitude, profundidade_m, nivel_agua_m, observacao,
       malha_id, papel_malha`
    )
    .eq("jazida_id", jazidaId)
    .order("data_coleta", { ascending: false })
    .order("codigo", { ascending: true });

  if (error || !pontos) {
    if (error) logger.warn({ err: error }, "[jazida.listPontosByJazida]");
    return [];
  }
  if (pontos.length === 0) return [];

  const pontoIds = pontos.map((p) => p.id as string);

  const { data: camadas } = await supabase
    .from("ponto_coleta_camada")
    .select(
      `id, ponto_coleta_id, ordem, cota_inicial_m, cota_final_m, espessura_m,
       horizonte_aproveitavel, descricao`
    )
    .in("ponto_coleta_id", pontoIds)
    .order("ordem", { ascending: true });

  const camadasByPonto = new Map<string, PontoColetaCamadaRow[]>();
  for (const c of (camadas ?? []) as unknown as PontoColetaCamadaRow[]) {
    const list = camadasByPonto.get(c.ponto_coleta_id) ?? [];
    list.push(c);
    camadasByPonto.set(c.ponto_coleta_id, list);
  }

  const fotos = await listPontoFotos(pontoIds);
  const fotosByPonto = new Map<string, PontoFotoRow[]>();
  for (const f of fotos) {
    const list = fotosByPonto.get(f.ponto_coleta_id) ?? [];
    list.push({ id: f.id, url: f.url, nome_arquivo: f.nome_arquivo });
    fotosByPonto.set(f.ponto_coleta_id, list);
  }

  return pontos.map((p) => {
    const row = p as Record<string, unknown>;
    const id = row.id as string;
    return {
      ...(row as unknown as PontoColetaRow),
      camadas: camadasByPonto.get(id) ?? [],
      fotos: fotosByPonto.get(id) ?? [],
    };
  });
}

export async function createPontoColeta(
  payload: PontoColetaInsertPayload,
  geo: GeoCaptura | null
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return {
      error:
        "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.",
    };
  }

  const { data, error } = await supabase
    .from("ponto_coleta")
    .insert({
      tenant_id: tenantId,
      criado_por: user.id,
      ...payload,
      ...buildGeoAuditPayload(geo),
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[jazida.createPontoColeta]");
    if (/duplicate key/i.test(error.message)) {
      return { error: "Já existe um ponto com este código nesta jazida." };
    }
    if (/violates row-level security policy/i.test(error.message)) {
      return { error: "Acesso negado." };
    }
    return { error: "Falha ao salvar o ponto de coleta." };
  }
  return { id: data.id as string };
}

export async function createPontoColetaCamada(
  pontoColetaId: string,
  input: PontoColetaCamadaInput
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { error: "Sessão não confirmada. Atualize a página." };

  const { data, error } = await supabase
    .from("ponto_coleta_camada")
    .insert({
      tenant_id: tenantId,
      ponto_coleta_id: pontoColetaId,
      ...input,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[jazida.createPontoColetaCamada]");
    if (/duplicate key/i.test(error.message)) {
      return { error: "Já existe uma camada com esta ordem no ponto." };
    }
    return { error: "Falha ao salvar a camada." };
  }
  return { id: data.id as string };
}

export async function excluirPontoColetaCamada(id: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();
  await requireUser();
  const { error } = await supabase
    .from("ponto_coleta_camada")
    .update({ excluido_em: new Date().toISOString() })
    .eq("id", id);
  if (error) {
    logger.warn({ err: error }, "[jazida.excluirPontoColetaCamada]");
    return { ok: false, error: "Falha ao excluir a camada." };
  }
  return { ok: true };
}

export interface PontoSelectOption {
  id: string;
  nome: string;
  codigo?: string | null;
}

/**
 * T-127: opções pra ref_tipo='ponto_coleta' em EnsaioFormPanel. Tenant-wide
 * (mesmo critério T-71 dos estudos) — RLS member-wide do domínio jazida
 * resolve o acesso. Label carrega a jazida porque o código do ponto só é
 * único dentro dela.
 */
export async function listPontosForEnsaioSelect(): Promise<PontoSelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ponto_coleta")
    .select("id, codigo, jazida(nome_curto)")
    .is("excluido_em", null)
    .order("codigo", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida.listPontosForEnsaioSelect]");
    return [];
  }
  return (
    // supabase-js tipa join aninhado como array — ponto_coleta:1 jazida:N aqui
    // é sempre 0..1 (FK), mas o tipo inferido pede o índice.
    data as { id: string; codigo: string; jazida: { nome_curto: string }[] | null }[]
  ).map((r) => ({
    id: r.id,
    // O form renderiza `${codigo} · ${nome}` — nome carrega só a jazida.
    nome: r.jazida?.[0]?.nome_curto ?? "Ponto de coleta",
    codigo: r.codigo,
  }));
}

/**
 * Pontos de coleta com coordenada, tenant-wide (RLS member-wide do domínio
 * jazida), para a camada somente-leitura do mapa de sondagens — §Sondagens D6.
 */
export async function listPontosColetaParaMapa(): Promise<PontoColetaMapa[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ponto_coleta")
    .select("id, codigo, latitude, longitude, jazida_id")
    .is("excluido_em", null)
    .not("latitude", "is", null)
    .not("longitude", "is", null);

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida.listPontosColetaParaMapa]");
    return [];
  }
  // numeric chega como string pelo PostgREST; o filtro se repete aqui porque
  // um ponto sem coordenada não tem como virar feição no mapa.
  return (data as Record<string, unknown>[])
    .map((r) => ({
      id: r.id as string,
      codigo: r.codigo as string,
      latitude: r.latitude === null ? NaN : Number(r.latitude),
      longitude: r.longitude === null ? NaN : Number(r.longitude),
      jazida_id: r.jazida_id as string,
    }))
    .filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
}

// ---------------------------------------------------------------------------
// Fotos — bucket `campo-fotos` (mesmo bucket do T-66; path próprio de jazida)
// ---------------------------------------------------------------------------

interface FotoMetaRow extends PontoFotoRow {
  ponto_coleta_id: string;
  storage_key: string;
}

export async function listPontoFotos(
  pontoIds: string[]
): Promise<(FotoMetaRow & { ponto_coleta_id: string })[]> {
  const supabase = await createServerClient();
  if (pontoIds.length === 0) return [];

  const { data, error } = await supabase
    .from("ponto_coleta_foto")
    .select("id, ponto_coleta_id, storage_key, nome_arquivo")
    .in("ponto_coleta_id", pontoIds)
    .order("criado_em", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida.listPontoFotos]");
    return [];
  }

  const fotos = data as Record<string, unknown>[];
  if (fotos.length === 0) return [];

  // T-113: 1 chamada HTTP para todas as fotos (antes: 1 `createSignedUrl` por
  // foto num for-loop — o acervo do T-121 traz pontos de coleta em volume
  // que faz esse N+1 doer de verdade). `createSignedUrls` devolve a URL
  // casada por `path`, então mapeamos de volta por `storage_key`.
  const keys = fotos.map((f) => f.storage_key as string);
  const { data: signedList, error: signErr } = await supabase.storage
    .from("campo-fotos")
    .createSignedUrls(keys, 3600);

  if (signErr) {
    logger.warn({ err: signErr }, "[jazida.listPontoFotos.createSignedUrls]");
  }

  const urlPorKey = new Map<string, string>();
  for (const s of signedList ?? []) {
    if (s.path && s.signedUrl) urlPorKey.set(s.path, s.signedUrl);
  }

  return fotos.map((f) => {
    const key = f.storage_key as string;
    return {
      id: f.id as string,
      ponto_coleta_id: f.ponto_coleta_id as string,
      storage_key: key,
      nome_arquivo: f.nome_arquivo as string,
      url: urlPorKey.get(key) ?? "",
    };
  });
}

export async function attachPontoFoto(params: {
  pontoColetaId: string;
  jazidaId: string;
  file: File;
  /**
   * Identificador do envio (gerado no aparelho; mesmo mecanismo de `attachFoto`, sem migration). Vira o `id` da linha
   * (chave primária) e entra no caminho do arquivo: o segundo envio igual devolve a mesma foto, sem arquivo nem linha nova.
   */
  envioId?: string;
}): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return {
      error:
        "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.",
    };
  }

  const { envioId } = params;
  const jaGravado = async (): Promise<string | null> => {
    const { data: ja } = await supabase
      .from("ponto_coleta_foto")
      .select("id")
      .eq("id", envioId)
      .eq("ponto_coleta_id", params.pontoColetaId)
      .maybeSingle();
    return (ja?.id as string | undefined) ?? null;
  };
  if (envioId) {
    const ja = await jaGravado();
    if (ja) return { id: ja };
  }

  const nome = `${envioId ?? Date.now()}-${params.file.name.replace(/[^\w.\-]/g, "_")}`;
  const path = `${tenantId}/${params.jazidaId}/${params.pontoColetaId}/${nome}`;

  const { error: upErr } = await supabase.storage.from("campo-fotos").upload(path, params.file, {
    cacheControl: "3600",
    upsert: false,
    contentType: params.file.type || "image/jpeg",
  });
  // Com identificador, "o arquivo já existe" = envio anterior subiu e morreu antes de gravar a linha: segue e grava.
  const arquivoJaEstava =
    !!envioId && !!upErr && (/already exists|duplicate/i.test(upErr.message) || String((upErr as { statusCode?: unknown }).statusCode) === "409");
  if (upErr && !arquivoJaEstava) {
    logger.warn({ err: upErr }, "[jazida.attachPontoFoto] upload");
    return { error: "Falha no upload da foto." };
  }

  const { data, error: dbErr } = await supabase
    .from("ponto_coleta_foto")
    .insert({
      ...(envioId ? { id: envioId } : {}),
      tenant_id: tenantId,
      ponto_coleta_id: params.pontoColetaId,
      storage_key: path,
      nome_arquivo: params.file.name,
      mime: params.file.type || "image/jpeg",
      tamanho_bytes: params.file.size,
      criado_por: user.id,
    })
    .select("id")
    .single();
  if (dbErr && envioId && (dbErr as { code?: string }).code === "23505") {
    // Dois envios iguais ao mesmo tempo: o outro gravou primeiro (mesmo arquivo, fica). Se o id é de outro registro, apaga o arquivo.
    const ja = await jaGravado();
    if (ja) return { id: ja };
    const { error: rmErr } = await supabase.storage.from("campo-fotos").remove([path]);
    if (rmErr) logger.warn({ err: rmErr }, "[jazida.attachPontoFoto] storage (objeto órfão)");
    return { error: "Não deu para confirmar este envio. Selecione a foto e tente enviar de novo." };
  }
  if (dbErr) {
    logger.warn({ err: dbErr }, "[jazida.attachPontoFoto] registro");
    return { error: "Foto enviada, mas falhou ao registrar." };
  }
  return { id: data.id as string };
}

// ---------------------------------------------------------------------------
// Estudos vinculados — histórico de caracterização
// ---------------------------------------------------------------------------

export async function listEstudosByJazida(jazidaId: string): Promise<EstudoJazidaRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("estudo_solo")
    .select("id, numero, nome_fonte, isc_alvo, ativo, criado_em")
    .eq("jazida_id", jazidaId)
    .order("criado_em", { ascending: false });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida.listEstudosByJazida]");
    return [];
  }
  return (data ?? []) as unknown as EstudoJazidaRow[];
}

// ---------------------------------------------------------------------------
// Export canônico origens-destinos-jazida.xlsx (Estrata)
// 10 colunas na ordem exata das Instruções BD GPV §13.1 — PaviCycle é a
// fonte operacional que alimenta o estrata.studio (produtos complementares).
// ---------------------------------------------------------------------------

export interface OrigemDestinoExportRow {
  ID: string;
  Nome: string;
  Tipo: "JAZIDA" | "PEDREIRA" | "EMPRESTIMO";
  Municipio: string;
  UF: string;
  "Km ref": string;
  Latitude: string;
  Longitude: string;
  "Google Maps URL": string;
  Observacao: string;
}

const TIPO_EXPORT: Readonly<Record<JazidaTipo, "JAZIDA" | "PEDREIRA" | "EMPRESTIMO">> =
  Object.freeze({
    jazida: "JAZIDA",
    pedreira: "PEDREIRA",
    emprestimo: "EMPRESTIMO",
  });

export function buildOrigemDestinoRow(j: JazidaDetalheRow | JazidaListRow): OrigemDestinoExportRow {
  const hasCoords = typeof j.latitude === "number" && typeof j.longitude === "number";
  const observacoes: string[] = [];
  if ("uso_previsto" in j && j.uso_previsto) observacoes.push(j.uso_previsto);
  if (j.volume_aproveitavel_m3 !== null) {
    observacoes.push(`Volume aproveitável: ${j.volume_aproveitavel_m3} m³`);
  }
  observacoes.push(`Confiança loc.: ${j.confianca_localizacao}`);
  return {
    ID: j.id,
    Nome: j.nome_curto,
    Tipo: TIPO_EXPORT[j.tipo],
    Municipio: j.municipio ?? "Não identificado",
    UF: j.uf ?? "",
    "Km ref": j.km_ref !== null ? String(j.km_ref) : "",
    Latitude: hasCoords ? String(j.latitude) : "",
    Longitude: hasCoords ? String(j.longitude) : "",
    "Google Maps URL": hasCoords
      ? `https://www.google.com/maps?q=${j.latitude},${j.longitude}`
      : "",
    Observacao: observacoes.join("; "),
  };
}

export async function buildOrigensDestinosExportRows(): Promise<OrigemDestinoExportRow[]> {
  const jazidas = await listJazidas();
  return jazidas.map(buildOrigemDestinoRow);
}

// ---------------------------------------------------------------------------
// Ficha de campo Etapa 1 (T-125) — caminho ONLINE chama a MESMA RPC
// `fn_sync_ponto_coleta` (mig 0072) que o drain offline usa via /api/sync.
// Um único caminho de persistência para os dois modos (ADR-002 D2): o
// componente sempre monta o payload com ids client-generated, e ou chama
// esta função direto (online) ou enfileira (offline) — zero duplicação de
// regra entre os dois modos.
// ---------------------------------------------------------------------------

export async function createPontoColetaComEvidencias(
  payload: PontoColetaCreatePayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  await requireUser();

  const p_payload = {
    jazida_id: payload.jazidaId,
    ponto: {
      id: payload.pontoColetaId,
      codigo: payload.codigo,
      data_coleta: payload.dataColeta,
      etapa: payload.etapa,
      campanha: payload.campanha,
      tipo_ponto: payload.tipoPonto,
      latitude: payload.latitude,
      longitude: payload.longitude,
      profundidade_m: payload.profundidadeM,
      nivel_agua_m: payload.nivelAguaM,
      observacao: payload.observacao,
      capturado_lat: payload.capturadoLat ?? "",
      capturado_lng: payload.capturadoLng ?? "",
    },
    camadas: payload.camadas.map((c) => ({
      id: c.id,
      ordem: c.ordem,
      cota_inicial_m: c.cotaInicialM,
      cota_final_m: c.cotaFinalM,
      espessura_m: c.espessuraM,
      horizonte_aproveitavel: c.horizonteAproveitavel,
      descricao: c.descricao,
    })),
    evidencias_ambientais: payload.evidenciasAmbientais.map((e) => ({
      item_key: e.itemKey,
      status: e.status,
    })),
  };

  const { data, error } = await supabase.rpc("fn_sync_ponto_coleta", { p_payload });
  if (error) {
    logger.warn({ err: error }, "[jazida.createPontoColetaComEvidencias]");
    return { error: "Falha ao salvar a ficha de campo. Tente novamente." };
  }
  return { id: (data as { pontoColetaId?: string })?.pontoColetaId ?? payload.pontoColetaId };
}

// ---------------------------------------------------------------------------
// T-127 — ponte ensaio↔camada (derivação na leitura)
// ---------------------------------------------------------------------------

/** Linha que a ponte consome — subconjunto de EnsaioListRow (lib/ensaio/schema). */
export interface EnsaioRefJazidaRow {
  id: string;
  tipo: string;
  resultado_valor: number | string | null;
  resultado_unidade: string | null;
}

/**
 * Ensaios cuja referência aponta pra ponto de coleta ou amostra desta jazida
 * (ref_tipo mig 0074). 4 queries em lote no padrão T-113 — pontos → camadas →
 * amostras → ensaios — nunca N+1. Amostra descartada não é filtrada aqui: o
 * ensaio aconteceu e segue contando como evidência (data_descarte ≠ exclusão).
 *
 * **RLS:** sem filtro de obra — a policy do `ensaio` (mig 0011) já exige
 * `user_has_obra(ensaio.obra_id)` e o domínio jazida é member-wide (0073).
 * Derivação pura em `ponte.ts::derivarPonte` (motor sugere, humano valida).
 */
export async function listEnsaiosByJazidaRef(jazidaId: string): Promise<EnsaioRefJazidaRow[]> {
  const supabase = await createServerClient();

  const { data: pontos } = await supabase
    .from("ponto_coleta")
    .select("id")
    .eq("jazida_id", jazidaId)
    .is("excluido_em", null);
  const pontoIds = ((pontos ?? []) as { id: string }[]).map((p) => p.id);

  const amostraIds: string[] = [];
  if (pontoIds.length > 0) {
    const { data: camadas } = await supabase
      .from("ponto_coleta_camada")
      .select("id")
      .in("ponto_coleta_id", pontoIds)
      .is("excluido_em", null);
    const camadaIds = ((camadas ?? []) as { id: string }[]).map((c) => c.id);
    if (camadaIds.length > 0) {
      const { data: amostras } = await supabase
        .from("amostra")
        .select("id")
        .in("ponto_coleta_camada_id", camadaIds)
        .is("excluido_em", null);
      amostraIds.push(...((amostras ?? []) as { id: string }[]).map((a) => a.id));
    }
  }

  const refIds = [...pontoIds, ...amostraIds];
  if (refIds.length === 0) return [];

  const { data, error } = await supabase
    .from("ensaio")
    .select("id, tipo, resultado_valor, resultado_unidade")
    .in("ref_tipo", ["ponto_coleta", "amostra"])
    .in("ref_id", refIds)
    .order("criado_em", { ascending: false });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[jazida.listEnsaiosByJazidaRef]");
    return [];
  }
  return data as unknown as EnsaioRefJazidaRow[];
}
