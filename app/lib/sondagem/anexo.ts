import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser, autorizar, podeAdministrar } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { detectarMimeArquivo, MIME_XLSX } from "@/lib/anexo/tipo";
import { nomeSeguro } from "@/lib/domain/format";
import {
  ANEXO_MAX_BYTES,
  ANEXO_MAX_ROTULO,
  TIPOS_FOTO_TESTEMUNHO,
  type SondagemAnexoRow,
  type TipoAnexo,
  type TipoAnexoBanco,
} from "./schema";

/**
 * Anexos da sondagem — SPECS-Pavicycle.studio.md §Sondagens §3.8.
 * Bucket `sondagem-anexos` (mig 0096), chave `<tenant>/<sondagem>/<uuid>-<nome>`.
 * Espelha `lib/anexo/queries.ts` (tarefa): mime pelo CONTEÚDO, linha antes do
 * objeto na exclusão. O R2 não aplica o `file_size_limit`/`allowed_mime_types`
 * do bucket: a validação daqui é a trava real.
 */

export const BUCKET_SONDAGEM_ANEXOS = "sondagem-anexos";
const URL_ASSINADA_S = 600;

/** = `allowed_mime_types` do bucket (mig 0096). DOCX fica de fora. */
const MIMES_ACEITOS = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", MIME_XLSX]);

const ERRO_TIPO = "Tipo de arquivo não aceito. Envie PDF, imagem (PNG, JPEG, WEBP) ou planilha XLSX.";
const ERRO_TAMANHO = `Arquivo acima de ${ANEXO_MAX_ROTULO}.`;
const ERRO_BOLETIM_NAO_PDF = "O boletim precisa ser um arquivo PDF.";
const ERRO_FOTO_NAO_IMAGEM = "A foto precisa ser uma imagem (PNG, JPEG ou WEBP).";
const ERRO_FOTO_OUTRO_TIPO = "Esta foto só vale para sondagem do tipo testemunho.";
const SEM_SONDAGEM = "Sondagem não encontrada ou sem permissão.";
const SEM_SESSAO = "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.";
const SO_ADMIN_REMOVE = "Só o administrador pode remover anexos.";
const AVISO_VOLTOU_RASCUNHO = "Sondagem voltou a rascunho: o PDF do boletim foi removido.";

export function tipoPadraoPorMime(mime: string): TipoAnexo {
  if (mime === "application/pdf") return "boletim_pdf";
  if (mime.startsWith("image/")) return "foto";
  if (mime === MIME_XLSX) return "planilha";
  return "outro";
}

/** Tamanho e tipo pelo conteúdo, antes de qualquer escrita. */
export async function validarArquivoAnexo(
  file: File
): Promise<{ ok: true; mime: string } | { ok: false; error: string }> {
  if (file.size > ANEXO_MAX_BYTES) return { ok: false, error: ERRO_TAMANHO };
  const cabecalho = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const mime = detectarMimeArquivo(cabecalho, file.name);
  if (!mime || !MIMES_ACEITOS.has(mime)) return { ok: false, error: ERRO_TIPO };
  return { ok: true, mime };
}

export async function anexarArquivoSondagem(args: {
  sondagemId: string;
  file: File;
  tipo?: TipoAnexoBanco;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const valido = await validarArquivoAnexo(args.file);
  if (!valido.ok) return valido;
  const fotoTestemunho = (TIPOS_FOTO_TESTEMUNHO as readonly string[]).includes(args.tipo ?? "");
  if (fotoTestemunho && !valido.mime.startsWith("image/")) return { ok: false, error: ERRO_FOTO_NAO_IMAGEM };
  // O PDF do boletim é o que libera a conferência: foto marcada como boletim não vale.
  if (args.tipo === "boletim_pdf" && valido.mime !== "application/pdf") return { ok: false, error: ERRO_BOLETIM_NAO_PDF };

  const user = await requireUser();
  const supabase = await createServerClient();
  // A sondagem precisa estar visível pela RLS ANTES de qualquer escrita no storage.
  const { data: sondagem } = await supabase
    .from("sondagem")
    .select("id, tenant_id, projeto_id, tipo")
    .eq("id", args.sondagemId)
    .maybeSingle();
  if (!sondagem) return { ok: false, error: SEM_SONDAGEM };
  if (fotoTestemunho && sondagem.tipo !== "testemunho") return { ok: false, error: ERRO_FOTO_OUTRO_TIPO };

  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return { ok: false, error: SEM_SESSAO };
  if (tenantId !== sondagem.tenant_id) return { ok: false, error: SEM_SONDAGEM };

  const path = `${tenantId}/${args.sondagemId}/${crypto.randomUUID()}-${nomeSeguro(args.file.name)}`;
  const storage = supabase.storage.from(BUCKET_SONDAGEM_ANEXOS);
  const { error: upErr } = await storage.upload(path, args.file, {
    cacheControl: "3600",
    upsert: false,
    contentType: valido.mime,
  });
  if (upErr) {
    logger.warn({ err: upErr }, "[sondagem.anexo] upload");
    return { ok: false, error: "Falha no upload do arquivo. Tente novamente." };
  }

  const { data, error } = await supabase
    .from("sondagem_anexo")
    .insert({
      tenant_id: tenantId,
      projeto_id: sondagem.projeto_id,
      sondagem_id: args.sondagemId,
      tipo: args.tipo ?? tipoPadraoPorMime(valido.mime),
      storage_key: path,
      nome_arquivo: args.file.name.slice(0, 255),
      mime: valido.mime,
      tamanho_bytes: args.file.size,
      criado_por: user.id,
    })
    .select("id")
    .single();
  if (error || !data) {
    logger.warn({ err: error }, "[sondagem.anexo] insert");
    // Sem linha, o objeto é órfão: a policy de delete do bucket libera.
    const { error: rmErr } = await storage.remove([path]);
    if (rmErr) logger.warn({ err: rmErr }, "[sondagem.anexo] limpeza do objeto órfão");
    return { ok: false, error: "Falha ao registrar o anexo. Tente novamente." };
  }
  return { ok: true, id: data.id as string };
}

/** Linhas de `getSondagem().anexos` → linhas de tela com URL assinada curta (10 min). */
export async function assinarAnexosSondagem(anexos: Record<string, unknown>[]): Promise<SondagemAnexoRow[]> {
  if (anexos.length === 0) return [];
  const supabase = await createServerClient();
  const keys = anexos.map((a) => a.storage_key as string);
  const { data, error } = await supabase.storage.from(BUCKET_SONDAGEM_ANEXOS).createSignedUrls(keys, URL_ASSINADA_S);
  if (error) logger.warn({ err: error }, "[sondagem.anexo] createSignedUrls");
  const urlPorKey = new Map<string, string>();
  for (const s of data ?? []) if (s.path && s.signedUrl) urlPorKey.set(s.path, s.signedUrl);
  return anexos.map((a) => ({
    id: a.id as string,
    tipo: a.tipo as TipoAnexoBanco,
    nome_arquivo: a.nome_arquivo as string,
    mime: a.mime as string,
    tamanho_bytes: Number(a.tamanho_bytes),
    criado_em: a.criado_em as string,
    url: urlPorKey.get(a.storage_key as string) ?? "",
  }));
}

/**
 * Exclui a linha (RLS: delete só admin, mig 0096) e depois o objeto. Se era o
 * último PDF do boletim de uma sondagem conferida, o trigger da mig 0098 a
 * devolve a rascunho na mesma transação; aqui só se relê o status para avisar.
 * `justificativa` não tem coluna: vai para o log da exclusão.
 */
export async function excluirAnexoSondagem(
  anexoId: string,
  justificativa?: string
): Promise<{ ok: true; sondagemId: string; avisos: string[] } | { ok: false; error: string }> {
  await requireUser();
  if (!podeAdministrar(await autorizar())) return { ok: false, error: SO_ADMIN_REMOVE };
  const supabase = await createServerClient();

  const statusDe = async (sondagemId: string): Promise<string | null> => {
    const { data } = await supabase.from("sondagem").select("status").eq("id", sondagemId).maybeSingle();
    return (data as { status?: string } | null)?.status ?? null;
  };
  const { data: previa } = await supabase
    .from("sondagem_anexo")
    .select("sondagem_id, tipo")
    .eq("id", anexoId)
    .maybeSingle();
  const antes = previa && (previa as { tipo: string }).tipo === "boletim_pdf" ? await statusDe((previa as { sondagem_id: string }).sondagem_id) : null;

  const { data, error } = await supabase
    .from("sondagem_anexo")
    .delete()
    .eq("id", anexoId)
    .select("storage_key, sondagem_id, tipo");
  if (error) {
    logger.warn({ err: error }, "[sondagem.anexo] delete");
    // Regra do banco (0225) já escrita para o usuário; qualquer outro texto do banco fica fora da tela.
    if (error.code === "23514" && error.message.startsWith("Este testemunho já foi extraído")) return { ok: false, error: error.message };
    return { ok: false, error: "Falha ao excluir o anexo. Tente novamente." };
  }
  const linha = (data as { storage_key: string; sondagem_id: string; tipo: string }[] | null)?.[0];
  if (!linha) return { ok: false, error: "Anexo não encontrado ou sem permissão." };
  logger.info({ anexoId, sondagemId: linha.sondagem_id, tipo: linha.tipo, justificativa }, "[sondagem.anexo] excluído");

  const avisos: string[] = [];
  if (antes === "conferida" && (await statusDe(linha.sondagem_id)) === "rascunho") avisos.push(AVISO_VOLTOU_RASCUNHO);

  const { error: rmErr } = await supabase.storage.from(BUCKET_SONDAGEM_ANEXOS).remove([linha.storage_key]);
  if (rmErr) logger.warn({ err: rmErr }, "[sondagem.anexo] storage (objeto órfão)");
  return { ok: true, sondagemId: linha.sondagem_id, avisos };
}
