import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";

/**
 * Queries server-only genéricas para anexos (`anexo` polimórfico) + bucket
 * `campo-fotos`. Extraído de `trecho`/`pilha`/`levantamento_rap` (T-66/T-110),
 * que reimplementavam exatamente esta mesma lógica por entidade.
 */

export interface AnexoFotoRow {
  id: string;
  storage_key: string;
  nome_arquivo: string | null;
  criado_em: string;
  url: string;
}

export interface AnexoRow extends AnexoFotoRow {
  mime: string | null;
  tamanho_bytes: number | null;
  criado_por: string | null;
}

/** Lista anexos de uma entidade com signed URLs em lote (bucket privado). */
export async function listFotosPorEntidade(
  entidadeTipo: string,
  entidadeId: string,
  bucket = "campo-fotos"
): Promise<AnexoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("anexo")
    .select("id, storage_key, nome_arquivo, criado_em, mime, tamanho_bytes, criado_por")
    .eq("entidade_tipo", entidadeTipo)
    .eq("entidade_id", entidadeId)
    .order("criado_em", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, `[anexo.listFotosPorEntidade:${entidadeTipo}]`);
    return [];
  }
  if (data.length === 0) return [];

  const keys = data.map((a) => a.storage_key as string);
  const { data: signedList, error: signErr } = await supabase.storage
    .from(bucket)
    .createSignedUrls(keys, 3600);
  if (signErr) {
    logger.warn({ err: signErr }, `[anexo.listFotosPorEntidade:${entidadeTipo}] createSignedUrls`);
  }

  const urlPorKey = new Map<string, string>();
  for (const s of signedList ?? []) {
    if (s.path && s.signedUrl) urlPorKey.set(s.path, s.signedUrl);
  }

  return data.map((a) => {
    const key = a.storage_key as string;
    return {
      id: a.id as string,
      storage_key: key,
      nome_arquivo: (a.nome_arquivo as string | null) ?? null,
      criado_em: a.criado_em as string,
      url: urlPorKey.get(key) ?? "",
      mime: (a.mime as string | null) ?? null,
      tamanho_bytes: (a.tamanho_bytes as number | null) ?? null,
      criado_por: (a.criado_por as string | null) ?? null,
    };
  });
}

function translateUploadErrorDefault(_message: string): string {
  return "Falha no upload da foto.";
}

/**
 * Upload de foto de campo (`campo-fotos`) + insert em `anexo`.
 *
 * Path: `<tenant_id>/<obra_id>/<entidade_id>/<timestamp>-<filename>`.
 * `translateUploadError` permite ao caller customizar a mensagem de erro do
 * upload (ex.: `trecho` distingue "already exists" / "policy").
 */
export async function attachFoto(params: {
  entidadeTipo: string;
  entidadeId: string;
  obraId: string;
  file: File;
  translateUploadError?: (message: string) => string;
  bucket?: string;
  /** Mime já validado pelo conteúdo; sem ele vale o declarado pelo browser. */
  mime?: string;
  /**
   * 0199 (DECISÃO-231): identificador do envio, gerado no aparelho. Vira o `id` do anexo (chave primária) e entra no
   * caminho do arquivo. O segundo envio do mesmo identificador devolve o mesmo anexo, sem subir arquivo nem inserir.
   * Sem ele: comportamento de sempre (pilha de RAP e telas antigas).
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
      .from("anexo")
      .select("id")
      .eq("id", envioId)
      .eq("entidade_tipo", params.entidadeTipo)
      .eq("entidade_id", params.entidadeId)
      .maybeSingle();
    return (ja?.id as string | undefined) ?? null;
  };
  if (envioId) {
    const ja = await jaGravado();
    if (ja) return { id: ja };
  }

  const nomeSeguro = params.file.name.replace(/[^\w.\-]/g, "_");
  const nome = `${envioId ?? Date.now()}-${nomeSeguro}`;
  const path = `${tenantId}/${params.obraId}/${params.entidadeId}/${nome}`;
  const bucket = params.bucket ?? "campo-fotos";
  const mime = params.mime ?? (params.file.type || "image/jpeg");

  const { error: upErr } = await supabase.storage.from(bucket).upload(path, params.file, {
    cacheControl: "3600",
    upsert: false,
    contentType: mime,
  });
  // Com identificador, "o arquivo já existe" = um envio anterior do mesmo identificador subiu e morreu antes de gravar o
  // anexo. O caminho é o mesmo: segue e grava, sem arquivo sobrando.
  const arquivoJaEstava =
    !!envioId && !!upErr && (/already exists|duplicate/i.test(upErr.message) || String((upErr as { statusCode?: unknown }).statusCode) === "409");
  if (upErr && !arquivoJaEstava) {
    logger.warn({ err: upErr }, `[anexo.attachFoto:${params.entidadeTipo}] upload`);
    const translate = params.translateUploadError ?? translateUploadErrorDefault;
    return { error: translate(upErr.message) };
  }

  const { data, error: dbErr } = await supabase
    .from("anexo")
    .insert({
      ...(envioId ? { id: envioId } : {}),
      tenant_id: tenantId,
      obra_id: params.obraId,
      entidade_tipo: params.entidadeTipo,
      entidade_id: params.entidadeId,
      storage_key: path,
      nome_arquivo: params.file.name,
      mime,
      tamanho_bytes: params.file.size,
      criado_por: user.id,
    })
    .select("id")
    .single();
  if (dbErr && envioId && (dbErr as { code?: string }).code === "23505") {
    // Dois envios do mesmo identificador ao mesmo tempo: o outro gravou primeiro. O arquivo é o mesmo (caminho fixo), fica.
    const ja = await jaGravado();
    if (ja) return { id: ja };
    // Identificador já usado por outro registro: o arquivo que subiu não tem anexo; apaga para não sobrar.
    const { error: rmErr } = await supabase.storage.from(bucket).remove([path]);
    if (rmErr) logger.warn({ err: rmErr }, `[anexo.attachFoto:${params.entidadeTipo}] storage (objeto órfão)`);
    return { error: "Não deu para confirmar este envio. Selecione a foto e tente enviar de novo." };
  }
  if (dbErr) {
    logger.warn({ err: dbErr }, `[anexo.attachFoto:${params.entidadeTipo}] anexo`);
    return { error: "Foto enviada, mas falhou ao registrar o anexo." };
  }
  return { id: data.id as string };
}

/**
 * Exclui o anexo e depois o objeto. A RLS de `anexo` decide quem pode (mig
 * 0088: autor, gestor ou admin); a policy do bucket só libera objeto órfão.
 */
export async function excluirAnexo(params: {
  anexoId: string;
  bucket: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("anexo")
    .delete()
    .eq("id", params.anexoId)
    .select("storage_key");
  if (error) {
    logger.warn({ err: error }, "[anexo.excluirAnexo] delete");
    return { ok: false, error: "Falha ao excluir o anexo." };
  }
  if (!data || data.length === 0) {
    return {
      ok: false,
      error: "Só quem enviou o arquivo, um gestor da obra ou o admin pode excluí-lo.",
    };
  }
  const key = data[0].storage_key as string;
  const { error: rmErr } = await supabase.storage.from(params.bucket).remove([key]);
  if (rmErr) logger.warn({ err: rmErr }, "[anexo.excluirAnexo] storage (objeto órfão)");
  return { ok: true };
}
