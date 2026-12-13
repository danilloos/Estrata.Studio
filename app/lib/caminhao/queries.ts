import "server-only";

import { logger } from "@/lib/logger";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import type { AnguloFoto } from "./status";
import type { CaminhaoFormValues, CaminhaoListRow, MotoristaAtual } from "./schema";

/**
 * Queries do caminhão do cliente (T-250 fatia 2, DECISÃO-68).
 * Cadastro atômico por `criar_caminhao`; fotos em `caminhao_foto` + bucket
 * `campo-fotos` (L22: `anexo` exige obra, o caminhão é do cliente).
 */

const BUCKET = "campo-fotos";
const EXT_POR_MIME: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const MSG_SESSAO = "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.";

const MSG_CAMINHAO: MensagensErroBanco = {
  rls: "Empreiteira não habilitada (vigente) para você nesta obra, ou sem permissão para cadastrar caminhão. Peça ao administrador do cliente para habilitar a empreiteira.",
  duplicado: "Já existe um caminhão com esta placa neste cliente.",
  referencia: "Empreiteira inválida para este cliente.",
  checagem: "Confira a placa e as capacidades (t e m³).",
  sessao: MSG_SESSAO,
  padrao: "Falha ao salvar o caminhão.",
};

const MSG_FOTO: MensagensErroBanco = {
  rls: "Você não tem permissão para enviar fotos do caminhão.",
  sessao: MSG_SESSAO,
  padrao: "Foto enviada, mas falhou ao registrar. Tente de novo.",
};

export async function listCaminhoes(): Promise<CaminhaoListRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("caminhao")
    .select(
      "id, placa, capacidade_t, capacidade_m3, ativo, empreiteira:empreiteira_id(id, nome), caminhao_foto(angulo), caminhao_motorista(nome, whatsapp)"
    )
    .order("placa", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[caminhao.listCaminhoes]");
    return [];
  }
  type Bruto = {
    id: string;
    placa: string;
    capacidade_t: number | string;
    capacidade_m3: number | string;
    ativo: boolean;
    empreiteira: { id: string; nome: string } | null;
    caminhao_foto: { angulo: string }[] | null;
    caminhao_motorista: MotoristaAtual | MotoristaAtual[] | null;
  };
  return ((data ?? []) as unknown as Bruto[]).map((r) => ({
    id: r.id,
    placa: r.placa,
    capacidade_t: Number(r.capacidade_t),
    capacidade_m3: Number(r.capacidade_m3),
    ativo: r.ativo,
    empreiteira_id: r.empreiteira?.id ?? "",
    empreiteira_nome: r.empreiteira?.nome ?? "—",
    angulos: (r.caminhao_foto ?? []).map((f) => f.angulo),
    motorista: motoristaDe(r.caminhao_motorista),
  }));
}

/** Embed 1:1 do PostgREST vem como objeto (ou lista); a RLS devolve nulo a quem não vê. */
export function motoristaDe(v: MotoristaAtual | MotoristaAtual[] | null | undefined): MotoristaAtual | null {
  const m = Array.isArray(v) ? v[0] : v;
  return m ? { nome: m.nome, whatsapp: m.whatsapp } : null;
}

const MSG_MOTORISTA: MensagensErroBanco = {
  rls: "Você não tem permissão para trocar o motorista deste caminhão.",
  checagem: "Confira o nome do motorista e o WhatsApp (DDD + número).",
  sessao: MSG_SESSAO,
  padrao: "Falha ao trocar o motorista.",
};

/** Troca o motorista do caminhão (vale para as próximas saídas). */
export async function trocarMotorista(
  caminhaoId: string,
  nome: string,
  whatsapp: string
): Promise<{ ok?: true; error?: string }> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("trocar_motorista_caminhao", {
    p_caminhao: caminhaoId,
    p_nome: nome,
    p_whatsapp: whatsapp,
  });
  if (error) {
    logger.warn({ err: error }, "[caminhao.trocarMotorista]");
    return { error: mensagemErroBanco(error, MSG_MOTORISTA) };
  }
  return { ok: true };
}

/** Cria o caminhão (sem fotos); a placa é normalizada de novo no banco. */
export async function criarCaminhao(values: CaminhaoFormValues): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("criar_caminhao", {
    p_empreiteira: values.empreiteira_id,
    p_placa: values.placa,
    p_capacidade_t: values.capacidade_t,
    p_capacidade_m3: values.capacidade_m3,
    p_observacao: values.observacao ?? null,
    p_motorista_nome: values.motorista_nome,
    p_motorista_whatsapp: values.motorista_whatsapp,
  });
  if (error) {
    logger.warn({ err: error }, "[caminhao.criarCaminhao]");
    return { error: mensagemErroBanco(error, MSG_CAMINHAO) };
  }
  return { id: data as string };
}

/**
 * Empreiteiras do select de caminhão (DECISÃO-75): o admin do cliente vê todas
 * as ativas; os demais, só as com habilitação VIGENTE (`obra_empreiteira`) na
 * obra. A regra mora na função `empreiteiras_habilitadas` (0133/0134). Sem obra
 * ativa (`null`, o caminhão é do cliente), lista pelas obras em que o usuário cadastra.
 */
export async function listEmpreiteirasHabilitadas(obraId: string | null): Promise<{ id: string; nome: string }[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("empreiteiras_habilitadas", { p_obra: obraId });
  if (error) {
    logger.warn({ err: error }, "[caminhao.listEmpreiteirasHabilitadas]");
    return [];
  }
  return ((data ?? []) as { id: string; nome: string }[]).map((e) => ({ id: e.id, nome: e.nome }));
}

/**
 * Envia (ou troca) a foto de um ângulo. Ordem: sobe o arquivo novo, grava a
 * linha, só depois apaga o arquivo antigo — falha no meio nunca deixa o
 * caminhão sem foto nem aponta a linha para objeto inexistente.
 * `mime` já vem validado pelo conteúdo (`fotoComMimeReal`).
 */
export async function enviarFotoCaminhao(params: {
  caminhaoId: string;
  angulo: AnguloFoto;
  file: File;
  mime: string;
}): Promise<{ ok?: true; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { error: MSG_SESSAO };

  // O caminhão tem de ser do cliente (a RLS esconde o de outro).
  const { data: cam } = await supabase.from("caminhao").select("id").eq("id", params.caminhaoId).maybeSingle();
  if (!cam) return { error: "Caminhão não encontrado." };

  const { data: existente } = await supabase
    .from("caminhao_foto")
    .select("id, storage_key")
    .eq("caminhao_id", params.caminhaoId)
    .eq("angulo", params.angulo)
    .maybeSingle();

  const ext = EXT_POR_MIME[params.mime] ?? "jpg";
  const path = `${tenantId}/caminhao/${params.caminhaoId}/${params.angulo}-${Date.now()}.${ext}`;
  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, params.file, { cacheControl: "3600", upsert: false, contentType: params.mime });
  if (upErr) {
    logger.warn({ err: upErr }, "[caminhao.enviarFotoCaminhao] upload");
    return { error: "Falha no upload da foto. Confira a conexão e tente de novo." };
  }

  const campos = { storage_key: path, mime: params.mime, tamanho_bytes: params.file.size };
  let erroBanco: { code?: string | null; message?: string | null } | null = null;
  if (existente) {
    const { data, error } = await supabase
      .from("caminhao_foto")
      .update(campos)
      .eq("id", (existente as { id: string }).id)
      .select("id");
    erroBanco = error ?? (!data || data.length === 0 ? { code: "42501", message: "0 linhas" } : null);
  } else {
    const { error } = await supabase
      .from("caminhao_foto")
      .insert({
        caminhao_id: params.caminhaoId,
        tenant_id: tenantId,
        angulo: params.angulo,
        ...campos,
        criado_por: user.id,
      })
      .select("id")
      .single();
    erroBanco = error ?? null;
  }

  if (erroBanco) {
    logger.warn({ err: erroBanco }, "[caminhao.enviarFotoCaminhao] linha");
    const { error: rmErr } = await supabase.storage.from(BUCKET).remove([path]);
    if (rmErr) logger.warn({ err: rmErr }, "[caminhao.enviarFotoCaminhao] objeto órfão");
    return { error: mensagemErroBanco(erroBanco, MSG_FOTO) };
  }

  if (existente) {
    const antigo = (existente as { storage_key: string }).storage_key;
    const { error: rmErr } = await supabase.storage.from(BUCKET).remove([antigo]);
    if (rmErr) logger.warn({ err: rmErr }, "[caminhao.enviarFotoCaminhao] foto antiga (objeto órfão)");
  }
  return { ok: true };
}
