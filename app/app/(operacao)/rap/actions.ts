"use server";

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { PILHA_FORM_SCHEMA } from "@/lib/pilha/schema";
import { createPilha, attachPilhaFoto } from "@/lib/pilha/queries";
import { parseFormNumber } from "@/lib/form/parse-form-value";
import type { AnexoUploadState } from "@/components/campo/FotosCampoPanel";
import {
  LEVANTAMENTO_FORM_SCHEMA,
  buildLevantamentoInsert,
} from "@/lib/levantamento_rap/schema";
import {
  createLevantamento,
  attachLevantamentoFoto,
} from "@/lib/levantamento_rap/queries";
import { fotoComMimeReal } from "@/lib/anexo/tipo";
import { fieldErrorsFirstOf } from "@/lib/form/field-errors";
import { envioIdOuNada } from "@/lib/envio";

/**
 * Server Action — criar Pilha de RAP (T-19).
 *
 * Fluxo:
 *   1. requireUser → user.id (sessão)
 *   2. requireActiveObra → obraId (cookie `pavicycle_obra_id`)
 *   3. zod valida formData (campos da pilha)
 *   4. createPilha → RPC `create_pilha` → { id } | { error }
 *   5. revalidatePath("/rap")
 *
 * Diferença vs NF-e/Lote actions:
 *   - NÃO busca `tenant_id` em `app_user` — o RPC `create_pilha` lê via
 *     `current_tenant_id()` internamente (security definer). Menos 1 query
 *     e menos modo de falha.
 *   - Não há upload de PDF neste formulário (T-19 cadastro básico).
 *
 * Unicidade: `(obra_id, nome)` é único desde 0011 (índice `uq_pilha_obra_nome`).
 * Tentar inserir duplicata falha e é traduzida em pt-BR pela queries.ts.
 *
 * Retorno para o useFormState:
 *   { ok: true; pilhaId } | { ok: false; error?; fieldErrors? } | null
 */

export type CreatePilhaState =
  | { ok: true; pilhaId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function createPilhaAction(
  _prev: CreatePilhaState,
  formData: FormData
): Promise<CreatePilhaState> {
  // 1. Contexto server-side
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  // 2. Extrai valores do FormData (obra_id NÃO vem do form — vem do cookie)
  const raw = {
    nome: String(formData.get("nome") ?? "").trim(),
    usina_id: String(formData.get("usina_id") ?? "").trim(),
    rodovia: String(formData.get("rodovia") ?? "").trim(),
    km: String(formData.get("km") ?? "").trim(),
    municipio: String(formData.get("municipio") ?? "").trim(),
    sentido: String(formData.get("sentido") ?? "").trim(),
    cerca_tela: String(formData.get("cerca_tela") ?? "").trim(),
    tipo_estoque: String(formData.get("tipo_estoque") ?? "").trim(),
    latitude: parseFormNumber(formData.get("latitude")),
    longitude: parseFormNumber(formData.get("longitude")),
    observacao: String(formData.get("observacao") ?? "").trim(),
    // T-106 — qualidade do RAP
    teor_cap_residual_percent: parseFormNumber(
      formData.get("teor_cap_residual_percent")
    ),
    umidade_percent: parseFormNumber(formData.get("umidade_percent")),
    finos_percent: parseFormNumber(formData.get("finos_percent")),
    contaminacao: String(formData.get("contaminacao") ?? "").trim(),
  };

  // 3. Validação zod
  const parsed = PILHA_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFirstOf(parsed.error.issues);
    return { ok: false, fieldErrors, error: "Verifique os campos destacados." };
  }

  // 4. Insert via RPC (security definer; valida user_has_obra no corpo)
  const created = await createPilha({
    p_nome: parsed.data.nome,
    p_obra_id: obraId,
    p_rodovia: parsed.data.rodovia ?? null,
    p_km: parsed.data.km ?? null,
    p_municipio: parsed.data.municipio ?? null,
    p_sentido: parsed.data.sentido ?? null,
    p_cerca_tela: parsed.data.cerca_tela ?? null,
    p_tipo_estoque: parsed.data.tipo_estoque ?? null,
    p_latitude: typeof parsed.data.latitude === "number" ? parsed.data.latitude : null,
    p_longitude: typeof parsed.data.longitude === "number" ? parsed.data.longitude : null,
    p_observacao: parsed.data.observacao ?? null,
    p_usina_id: parsed.data.usina_id ?? null,
    p_capturado_lat: parseFormNumber(formData.get("capturado_lat")) ?? null,
    p_capturado_lng: parseFormNumber(formData.get("capturado_lng")) ?? null,
    p_teor_cap_residual_percent: parsed.data.teor_cap_residual_percent ?? null,
    p_umidade_percent: parsed.data.umidade_percent ?? null,
    p_finos_percent: parsed.data.finos_percent ?? null,
    p_contaminacao: parsed.data.contaminacao ?? null,
  });

  if (created.error || !created.id) {
    return { ok: false, error: created.error ?? "Falha ao criar pilha." };
  }

  // 5. Revalida lista
  revalidatePath("/rap");
  return { ok: true, pilhaId: created.id };
}

/**
 * Server Action — anexar foto de campo à pilha de RAP (T-110).
 *
 * Mesmo padrão de `anexarFotoAction` (aplicações, T-66): FormData com File
 * direto pro Storage (bucket `campo-fotos`) + registro em `anexo`
 * (entidade_tipo='pilha'). Só-online v1 — `FotosCampoPanel` desabilita o
 * upload quando offline.
 */
export async function anexarPilhaFotoAction(
  _prev: AnexoUploadState,
  formData: FormData
): Promise<AnexoUploadState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const pilhaId = String(formData.get("pilha_id") ?? "");
  const file = formData.get("foto");
  if (!pilhaId) return { ok: false, error: "Pilha não identificada." };
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Selecione uma foto." };
  }
  if (file.size > 8 * 1024 * 1024) {
    return { ok: false, error: "Foto acima de 8 MB." };
  }
  const foto = await fotoComMimeReal(file);
  if (!foto.ok) return { ok: false, error: foto.error };

  // 0203: identificador do envio gerado no aparelho; o segundo envio igual devolve o mesmo anexo (sem erro).
  const result = await attachPilhaFoto({ pilhaId, obraId, file: foto.file, envioId: envioIdOuNada(formData.get("envio_id")) });
  if (result.error || !result.id) {
    return { ok: false, error: result.error ?? "Falha no upload." };
  }
  revalidatePath(`/rap/${pilhaId}`);
  return { ok: true, anexoId: result.id };
}

export type CriarLevantamentoState =
  | { ok: true; levantamentoId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

/**
 * Server Action — registrar levantamento de volume (cubagem) — T-113.B.
 *
 * `levantamento_rap` nunca teve caminho de escrita (achado do T-106) — esta
 * é a primeira. Insert direto (RLS `levant_write` já valida tenant+obra),
 * sem RPC — mesmo padrão de `createNfeAction`/`createLoteAction`.
 */
export async function criarLevantamentoAction(
  _prev: CriarLevantamentoState,
  formData: FormData
): Promise<CriarLevantamentoState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const pilhaId = String(formData.get("pilha_id") ?? "");
  if (!pilhaId) {
    return { ok: false, error: "Pilha não identificada." };
  }

  const raw = {
    data: String(formData.get("data") ?? "").trim(),
    volume_m3: parseFormNumber(formData.get("volume_m3")),
    densidade: parseFormNumber(formData.get("densidade")),
    forma_levantamento: String(formData.get("forma_levantamento") ?? "").trim(),
    contaminacao: String(formData.get("contaminacao") ?? "").trim(),
    observacao: String(formData.get("observacao") ?? "").trim(),
  };

  const parsed = LEVANTAMENTO_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFirstOf(parsed.error.issues);
    return { ok: false, fieldErrors, error: "Verifique os campos destacados." };
  }

  const payload = buildLevantamentoInsert(parsed.data, pilhaId, obraId);
  const result = await createLevantamento(payload);
  if (result.error || !result.id) {
    return { ok: false, error: result.error ?? "Falha ao salvar o levantamento." };
  }

  revalidatePath(`/rap/${pilhaId}`);
  return { ok: true, levantamentoId: result.id };
}

/**
 * Server Action — anexar foto ao levantamento recém-criado (T-113.B).
 *
 * Mesmo padrão de `anexarPilhaFotoAction`/`anexarFotoAction` — só-online,
 * FormData com File direto pro Storage + registro em `anexo`
 * (entidade_tipo='levantamento_rap').
 */
export async function anexarLevantamentoFotoAction(
  _prev: AnexoUploadState,
  formData: FormData
): Promise<AnexoUploadState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const levantamentoId = String(formData.get("levantamento_id") ?? "");
  const pilhaId = String(formData.get("pilha_id") ?? "");
  const file = formData.get("foto");
  if (!levantamentoId) return { ok: false, error: "Levantamento não identificado." };
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Selecione uma foto." };
  }
  if (file.size > 8 * 1024 * 1024) {
    return { ok: false, error: "Foto acima de 8 MB." };
  }
  const foto = await fotoComMimeReal(file);
  if (!foto.ok) return { ok: false, error: foto.error };

  // Identificador do envio gerado no aparelho; o segundo envio igual devolve o mesmo anexo (sem erro).
  const result = await attachLevantamentoFoto({
    levantamentoId,
    obraId,
    file: foto.file,
    envioId: envioIdOuNada(formData.get("envio_id")),
  });
  if (result.error || !result.id) {
    return { ok: false, error: result.error ?? "Falha no upload." };
  }
  if (pilhaId) revalidatePath(`/rap/${pilhaId}`);
  return { ok: true, anexoId: result.id };
}

