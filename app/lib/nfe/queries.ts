import { logger } from "@/lib/logger";
import { randomUUID } from "node:crypto";
import { mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import type { NotaGravada } from "@/lib/domain/nfe/comparar";
import { createFornecedor } from "@/lib/fornecedor/queries";
import { semAcento } from "@/lib/domain/format";
import type { AcaoArquivoNfe, CriterioRepetida, NfeArquivoDados, NfeItemNota } from "./schema";
import { MSG_COMPLETAR_RECUSADO, MSG_NOTA_JA_LANCADA } from "./schema";
import { createServerClient } from "@/lib/supabase-server";
import { requireUser } from "@/lib/auth";
import { isNFeStatus, type NFeStatus } from "./status";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import type { NfeDetalhe, NfeLoteVinculado, NfeAnexo, NfeListRow } from "./schema";
import { LISTAGEM_PAGE_SIZE, rangeForPage } from "@/lib/domain/pagination";
import { nomeSeguro } from "@/lib/domain/format";

/**
 * Queries server-only para NF-e (T-11 / T-O0).
 *
 * Todas exigem `requireUser` + `requireActiveObra` no caller (layout já
 * garantiu para rotas `(operacao)`, mas chamadas externas devem reforçar).
 *
 * RLS filtra por tenant+obra automaticamente: o JWT leva `tenant_id` e o
 * `current_tenant_id()` no Postgres + a policy `nota_fiscal_select` validam
 * acesso. O `obra_id` é filtrado explicitamente aqui (escopo ativo).
 */

/** Interface mínima para opções de <select> (ligante, fornecedor, local). */
export interface SelectOption {
  id: string;
  nome: string;
  codigo?: string | null;
  cnpj?: string | null;
}

export interface ListNfesParams {
  page?: number;
  status?: NFeStatus;
}

export interface ListNfesResult {
  rows: NfeListRow[];
  total: number;
}

/**
 * Lista NF-es da obra ativa com joins de fornecedor/ligante/local.
 * Ordenado por data_nf DESC + numero DESC.
 *
 * T-64: `page` é opt-in — só pagina (`.range()`, page size 50) quando o
 * caller passa explicitamente (tela `/nfe`). Sem `page`, busca tudo
 * (comportamento anterior); `lib/pendencia/queries.ts` precisa do dataset
 * completo.
 *
 * Retorna `{rows:[], total:0}` em caso de erro (server loga warning) —
 * nunca lança para o cliente, que simplesmente vê uma lista vazia.
 */
export async function listNfes(
  obraId: string,
  params: ListNfesParams = {}
): Promise<ListNfesResult> {
  const supabase = await createServerClient();

  let query = supabase
    .from("nota_fiscal")
    .select(
      `
      id, numero, data_nf, quantidade_t, status,
      fornecedor_id, fornecedor:fornecedor(nome),
      ligante_id, ligante:ligante(nome, codigo),
      local_entrega_id, local_entrega:local_entrega(nome),
      ensaios, observacao, criado_em
      `,
      { count: "exact" }
    )
    .eq("obra_id", obraId);

  if (params.status) {
    query = query.eq("status", params.status);
  }

  query = query.order("data_nf", { ascending: false }).order("numero", { ascending: false });

  if (params.page !== undefined) {
    const { from, to } = rangeForPage(params.page, LISTAGEM_PAGE_SIZE);
    query = query.range(from, to);
  }

  const { data, error, count } = await query;

  if (error) {
    logger.warn({ err: error }, "[nfe.listNfes]");
    return { rows: [], total: 0 };
  }

  return { rows: (data ?? []).map((row) => normalizeListRow(row)), total: count ?? 0 };
}

/**
 * Insert de NF-e com tenant_id do JWT. A RLS policy valida que o tenant_id
 * enviado bate com `current_tenant_id()` — envio de tenant_id divergente
 * resulta em erro de RLS (não em silent cross-tenant insert).
 *
 * Retorna `{ id }` em sucesso ou `{ error }` em falha.
 */
export async function createNfe(
  obraId: string,
  payload: {
    numero: string;
    data_nf: string;
    ligante_id: string;
    quantidade_t: number;
    fornecedor_id?: string | null;
    local_entrega_id?: string | null;
    usina_id?: string | null;
    tanque_id?: string | null;
    data_chegada?: string | null;
    valor_unitario?: number | null;
    ensaios?: string | null;
    observacao?: string | null;
    status?: NFeStatus;
  }
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();

  // Lê tenant_id do JWT via RPC helper — Supabase não expõe direto, mas
  // a coluna `app_user.tenant_id` tem o mesmo valor (single-tenant por user).
  const { data: appUser, error: uErr } = await supabase
    .from("app_user")
    .select("tenant_id")
    .eq("id", user.id)
    .maybeSingle();

  if (uErr || !appUser?.tenant_id) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("nota_fiscal")
    .insert({
      tenant_id: appUser.tenant_id,
      obra_id: obraId,
      numero: payload.numero,
      data_nf: payload.data_nf,
      ligante_id: payload.ligante_id,
      quantidade_t: payload.quantidade_t,
      fornecedor_id: payload.fornecedor_id ?? null,
      local_entrega_id: payload.local_entrega_id ?? null,
      usina_id: payload.usina_id ?? null,
      tanque_id: payload.tanque_id ?? null,
      data_chegada: payload.data_chegada ?? null,
      valor_unitario: payload.valor_unitario ?? null,
      ensaios: payload.ensaios ?? null,
      observacao: payload.observacao ?? null,
      status: payload.status ?? "rascunho",
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[nfe.createNfe]");
    return { error: translatePgError(error) };
  }

  return { id: data.id };
}

/**
 * Upload do PDF da NF-e para o bucket `nfe-anexos` + insert na tabela `anexo`.
 * Path: `<tenant_id>/<obra_id>/<nf_id>/<filename>` (política T-10.1 exige).
 *
 * Idempotente: se chamado duas vezes com mesmo arquivo, cria 2 registros
 * (anexo é append-mostly; delete só via service_role).
 */
const NFE_PDF_MIME = "application/pdf";

export async function attachNfePdf(params: {
  nfId: string;
  obraId: string;
  tenantId: string;
  file: File;
}): Promise<{ storageKey?: string; anexoId?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();

  // T-224 F4: nome do cliente saneado na chave; o tipo é sempre PDF porque
  // `validateUpload` já conferiu a assinatura %PDF (o `file.type` é do navegador).
  const path = `${params.tenantId}/${params.obraId}/${params.nfId}/${nomeSeguro(params.file.name)}`;

  const { error: upErr } = await supabase.storage
    .from("nfe-anexos")
    .upload(path, params.file, {
      cacheControl: "3600",
      upsert: false,
      contentType: NFE_PDF_MIME,
    });

  if (upErr) {
    logger.warn({ err: upErr }, "[nfe.attachNfePdf] upload");
    return { error: translateStorageError(upErr.message) };
  }

  const { data, error: dbErr } = await supabase
    .from("anexo")
    .insert({
      tenant_id: params.tenantId,
      obra_id: params.obraId,
      entidade_tipo: "nota_fiscal",
      entidade_id: params.nfId,
      storage_key: path,
      nome_arquivo: params.file.name,
      mime: NFE_PDF_MIME,
      tamanho_bytes: params.file.size,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (dbErr) {
    logger.warn({ err: dbErr }, "[nfe.attachNfePdf] insert anexo");
    return { error: "Falha ao registrar o anexo. Tente novamente; se persistir, contate o suporte." };
  }

  return { storageKey: path, anexoId: data.id };
}

/** Lista ligantes ativos (catálogo global). */
export async function listLigantes(): Promise<SelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ligante")
    .select("id, nome, codigo")
    .eq("ativo", true)
    .order("codigo", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[nfe.listLigantes]");
    return [];
  }
  return (data ?? []).map((l) => ({ id: l.id, nome: l.nome, codigo: l.codigo }));
}

/** Lista fornecedores ativos do tenant. */
export async function listFornecedores(): Promise<SelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("fornecedor")
    .select("id, nome, cnpj")
    .eq("ativo", true)
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[nfe.listFornecedores]");
    return [];
  }
  return (data ?? []).map((f) => ({ id: f.id, nome: f.nome, cnpj: f.cnpj }));
}

/** Lista locais de entrega ativos da obra ativa. */
export async function listLocaisEntrega(obraId: string): Promise<SelectOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("local_entrega")
    .select("id, nome")
    .eq("obra_id", obraId)
    .eq("ativo", true)
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[nfe.listLocaisEntrega]");
    return [];
  }
  return (data ?? []).map((l) => ({ id: l.id, nome: l.nome }));
}

/** Conta anexos para cada NF-id (para coluna "Lotes" temporária — até T-13). */
export async function countAnexosByNf(
  nfIds: string[]
): Promise<Map<string, number>> {
  if (nfIds.length === 0) return new Map();
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("anexo")
    .select("entidade_id")
    .eq("entidade_tipo", "nota_fiscal")
    .in("entidade_id", nfIds);

  if (error) {
    logger.warn({ err: error }, "[nfe.countAnexosByNf]");
    return new Map();
  }
  const map = new Map<string, number>();
  for (const row of data ?? []) {
    const id = row.entidade_id as string;
    map.set(id, (map.get(id) ?? 0) + 1);
  }
  return map;
}

// ----------------------------------------------------------------------------
// Queries do Detalhe (T-12)
// ----------------------------------------------------------------------------

/**
 * Busca uma NF-e por id com joins de fornecedor/ligante/local.
 *
 * RLS filtra por tenant+obra: se o id não existe OU existe mas não é
 * acessível pelo usuário (outro tenant/obra), retorna `null`. O caller
 * (server page) deve chamar `notFound()` do Next nesse caso — produz 404 real.
 *
 * `obraId` reforça o escopo ativo (cookie). Em teoria redundante com RLS,
 * mas evita edge cases de cookie de obra ficar inconsistente com JWT.
 */
export async function getNfeById(
  id: string,
  obraId: string
): Promise<NfeDetalhe | null> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("nota_fiscal")
    .select(
      `
      id, numero, data_nf, quantidade_t, status, valor_unitario, data_chegada,
      ensaios, observacao, criado_em, atualizado_em, criado_por,
      fornecedor_id, fornecedor:fornecedor(id, nome, cnpj),
      ligante_id, ligante:ligante(id, nome, codigo),
      local_entrega_id, local_entrega:local_entrega(id, nome)
      `
    )
    .eq("id", id)
    .eq("obra_id", obraId)
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[nfe.getNfeById]");
    return null;
  }

  if (!data) return null;
  return normalizeDetalheRow(data);
}

/**
 * Lista lotes de usinagem vinculados a uma NF-e (trilha de rastreabilidade).
 *
 * T-13 (2026-07-16): a coluna `lote_usinagem.nfe_id` agora existe
 * (migration 0010) — a query está ativa. Antes de T-13, retornava `[]`.
 *
 * RLS filtra por tenant automaticamente; a query ordena por data_usinagem
 * desc (lotes mais recentes primeiro) com desempate por ticket.
 */
export async function listLotesByNf(nfId: string): Promise<NfeLoteVinculado[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lote_usinagem")
    .select("id, ticket, status, data_usinagem, quantidade_usinada_t")
    .eq("nfe_id", nfId)
    .order("data_usinagem", { ascending: false })
    .order("ticket", { ascending: false });

  if (error) {
    logger.warn({ err: error }, "[nfe.listLotesByNf]");
    return [];
  }

  return (data ?? []).map((l) => ({
    id: l.id,
    ticket: l.ticket,
    status: l.status as StatusBadgeStatus,
    data_usinagem: l.data_usinagem,
    quantidade_usinada_t: Number(l.quantidade_usinada_t ?? 0),
  }));
}

/**
 * Lista anexos (PDFs) de uma NF-e — tabela `anexo` com
 * `entidade_tipo='nota_fiscal' AND entidade_id=<nfId>`.
 *
 * RLS filtra por tenant automaticamente. Para gerar URL pública/assinada,
 * o caller usa o `storage_key` (path within bucket `nfe-anexos`).
 */
export async function listAnexosByNf(nfId: string): Promise<NfeAnexo[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("anexo")
    .select("id, storage_key, nome_arquivo, mime, tamanho_bytes, criado_em")
    .eq("entidade_tipo", "nota_fiscal")
    .eq("entidade_id", nfId)
    .order("criado_em", { ascending: false });

  if (error) {
    logger.warn({ err: error }, "[nfe.listAnexosByNf]");
    return [];
  }

  return (data ?? []).map((a) => ({
    id: a.id,
    storage_key: a.storage_key,
    nome_arquivo: a.nome_arquivo ?? null,
    mime: a.mime ?? null,
    tamanho_bytes: a.tamanho_bytes ?? null,
    criado_em: a.criado_em,
  }));
}

/**
 * Gera URL pública/assinada para download de anexo do bucket `nfe-anexos`.
 *
 * Bucket é privado (migration 0007 + 0008) → usamos `createSignedLink` que
 * gera URL temporária (default 60s). Para upload, o caller usa o client
 * browser; para download, redirect na server action com a URL assinada.
 *
 * Retorna `null` em erro (caller mostra nome sem link).
 */
export async function getAnexoSignedUrl(
  storageKey: string,
  expiresIn = 60
): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.storage
    .from("nfe-anexos")
    .createSignedUrl(storageKey, expiresIn);

  if (error || !data?.signedUrl) {
    logger.warn({ err: error ?? "sem signed url" }, "[nfe.getAnexoSignedUrl]");
    return null;
  }
  return data.signedUrl;
}

// ----------------------------------------------------------------------------
// Helpers internos
// ----------------------------------------------------------------------------

/** Normaliza a row do join (PostgREST retorna objetos singulares em arrays
 *  para 1:1 joins — desconstruímos para um flat NfeListRow. */
function normalizeListRow(row: unknown): NfeListRow {
  const r = row as Record<string, unknown>;
  const fornecedor = (r.fornecedor as { nome: string } | null) ?? null;
  const ligante =
    (r.ligante as { nome: string; codigo: string } | null) ?? null;
  const local = (r.local_entrega as { nome: string } | null) ?? null;
  const status = isNFeStatus(r.status as string) ? (r.status as NFeStatus) : "rascunho";

  return {
    id: r.id as string,
    numero: r.numero as string,
    data_nf: r.data_nf as string,
    quantidade_t: Number(r.quantidade_t ?? 0),
    status,
    fornecedor_id: (r.fornecedor_id as string | null) ?? null,
    fornecedor_nome: fornecedor?.nome ?? null,
    ligante_id: r.ligante_id as string,
    ligante_nome: ligante?.nome ?? "—",
    ligante_codigo: ligante?.codigo ?? "—",
    local_entrega_id: (r.local_entrega_id as string | null) ?? null,
    local_entrega_nome: local?.nome ?? null,
    ensaios: (r.ensaios as string | null) ?? null,
    observacao: (r.observacao as string | null) ?? null,
    criado_em: r.criado_em as string,
  };
}

/** Normaliza a row do detalhe — mesmas regras do `normalizeListRow` +
 *  campos extras (valor_unitario, data_chegada, atualizado_em, cnpj). */
function normalizeDetalheRow(row: unknown): NfeDetalhe {
  const r = row as Record<string, unknown>;
  const fornecedor =
    (r.fornecedor as { id: string; nome: string; cnpj: string | null } | null) ??
    null;
  const ligante =
    (r.ligante as { id: string; nome: string; codigo: string } | null) ?? null;
  const local =
    (r.local_entrega as { id: string; nome: string } | null) ?? null;
  const status = isNFeStatus(r.status as string) ? (r.status as NFeStatus) : "rascunho";

  return {
    id: r.id as string,
    numero: r.numero as string,
    data_nf: r.data_nf as string,
    quantidade_t: Number(r.quantidade_t ?? 0),
    status,
    valor_unitario:
      r.valor_unitario !== null && r.valor_unitario !== undefined
        ? Number(r.valor_unitario)
        : null,
    data_chegada: (r.data_chegada as string | null) ?? null,
    ensaios: (r.ensaios as string | null) ?? null,
    observacao: (r.observacao as string | null) ?? null,
    criado_em: r.criado_em as string,
    atualizado_em: (r.atualizado_em as string | null) ?? null,
    criado_por: (r.criado_por as string | null) ?? null,
    fornecedor_id: (r.fornecedor_id as string | null) ?? null,
    fornecedor_nome: fornecedor?.nome ?? null,
    fornecedor_cnpj: fornecedor?.cnpj ?? null,
    ligante_id: r.ligante_id as string,
    ligante_nome: ligante?.nome ?? null,
    ligante_codigo: ligante?.codigo ?? null,
    local_entrega_id: (r.local_entrega_id as string | null) ?? null,
    local_entrega_nome: local?.nome ?? null,
  };
}

/** Traduz mensagens comuns do Postgres para pt-BR amigável ao usuário. */
function translatePgError(err: ErroBancoEntrada | null | undefined): string {
  // Só o unique do número tem frase própria; outro unique cai no padrão.
  const numero = /numero/i.test(err?.message ?? "");
  return mensagemErroBanco(err, {
    duplicado: numero ? "Já existe uma NF-e com este número nesta obra." : undefined,
    referencia: "Referência inválida (ligante/fornecedor/local não existe).",
    rls: "Acesso negado: você não tem permissão nesta obra.",
    padrao: "Falha ao salvar NF-e.",
  });
}

function translateStorageError(message: string): string {
  if (/already exists/i.test(message)) {
    return "Já existe um arquivo com este nome para esta NF-e.";
  }
  if(/policy/i.test(message)) {
    return "Upload negado pela política do bucket (path fora do escopo do tenant).";
  }
  return "Falha no upload do anexo.";
}

export interface FichaResumoNfe {
  id: string;
  unique_id: string | null;
  /** T-92: código de exibição sequencial "PCS-000042" — texto principal na UI. */
  codigo_exibicao: string | null;
  fe_code: string;
  status: string;
  parecer: string | null;
}

/**
 * Ficha de recebimento vinculada a esta NF-e (funil control-usina,
 * unificação 2026-08-27) — usada pela seção "Análise do material" do
 * detalhe da NF-e. `null` quando a NF ainda não tem análise iniciada
 * (mostra botão "Iniciar análise" em vez do resumo).
 */
export async function getFichaResumoByNfe(
  nfeId: string
): Promise<FichaResumoNfe | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("id, unique_id, codigo_exibicao, fe_code, status, parecer")
    .eq("nfe_id", nfeId)
    .is("excluido_em", null)
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[nfe.getFichaResumoByNfe]");
    return null;
  }
  if (!data) return null;

  return {
    id: data.id as string,
    unique_id: (data.unique_id as string | null) ?? null,
    codigo_exibicao: (data.codigo_exibicao as string | null) ?? null,
    fe_code: data.fe_code as string,
    status: data.status as string,
    parecer: (data.parecer as string | null) ?? null,
  };
}

/**
 * Atualiza `nota_fiscal.status` — usado pelo sync automático
 * ficha→NF-e (unificação Recebimento de Carga, 2026-08-27):
 * ficha `validado`/parecer `aprovado` → `valido`; ficha `reprovado` →
 * `bloqueado`. RLS `nf_write` já cobre (qualquer membro com acesso à obra,
 * mesma trava de `ficha_write`) — sem necessidade de `createAdminClient`.
 *
 * Best-effort por design: chamador (`updateFichaStatus`) não deve deixar
 * essa falha desfazer a transição da ficha, só logar.
 */
export async function updateNfeStatus(
  nfeId: string,
  obraId: string,
  status: NFeStatus
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("nota_fiscal")
    .update({ status })
    .eq("id", nfeId)
    .eq("obra_id", obraId);

  if (error) {
    logger.warn({ err: error }, "[nfe.updateNfeStatus]");
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

// ----------------------------------------------------------------------------
// Funil control-usina — recebimento de carga (2026-08-24)
// ----------------------------------------------------------------------------

export interface NfePendenteEnsaioOption {
  id: string;
  numero: string;
  data_nf: string;
  data_chegada: string | null;
  quantidade_t: number;
  ligante_nome: string;
  /** Código canônico do ligante (convenção ANP, ex.: "CAP-50-70") — T-91. */
  ligante_codigo: string;
}

/**
 * NF-es de ligante/emulsão da usina que ainda não têm ficha de
 * caracterização vinculada (`ficha_en_saio.nfe_id`) — candidatas do passo
 * "recebimento de carga" do funil control-usina. 2-query (mesmo padrão do
 * resto do repo): busca as NF-es da usina, depois filtra fora as que já
 * têm ficha (client-side, N tipicamente pequeno por usina).
 */
export async function listNfesPendentesEnsaio(
  obraId: string,
  usinaId: string
): Promise<NfePendenteEnsaioOption[]> {
  const supabase = await createServerClient();

  const { data, error } = await supabase
    .from("nota_fiscal")
    .select(
      "id, numero, data_nf, data_chegada, quantidade_t, ligante:ligante(nome, codigo)"
    )
    .eq("obra_id", obraId)
    .eq("usina_id", usinaId)
    .order("data_chegada", { ascending: false })
    .order("data_nf", { ascending: false });

  if (error) {
    logger.warn({ err: error }, "[nfe.listNfesPendentesEnsaio]");
    return [];
  }
  if (!data || data.length === 0) return [];

  const ids = data.map((n) => n.id as string);
  const { data: comFicha, error: fichaErr } = await supabase
    .from("ficha_en_saio")
    .select("nfe_id")
    .in("nfe_id", ids);
  if (fichaErr) {
    logger.warn({ err: fichaErr }, "[nfe.listNfesPendentesEnsaio.comFicha]");
  }
  const jaTemFicha = new Set(
    (comFicha ?? []).map((f) => f.nfe_id as string)
  );

  return data
    .filter((n) => !jaTemFicha.has(n.id as string))
    .map((n) => {
      const lig = n.ligante as unknown as { nome: string; codigo: string } | { nome: string; codigo: string }[] | null;
      const ligante = Array.isArray(lig) ? lig[0] : lig;
      return {
        id: n.id as string,
        numero: n.numero as string,
        data_nf: n.data_nf as string,
        data_chegada: (n.data_chegada as string | null) ?? null,
        quantidade_t: Number(n.quantidade_t),
        ligante_nome: ligante?.nome ?? "—",
        ligante_codigo: ligante?.codigo ?? "—",
      };
    });
}

// ----------------------------------------------------------------------------
// Nota por arquivo (XML ou PDF) — migration 0274
// ----------------------------------------------------------------------------

const COLUNAS_NOTA_GRAVADA =
  "id, obra_id, numero, data_nf, quantidade_t, fornecedor_id, chave_acesso, serie, modelo, emitente_cnpj, emitente_nome, natureza_operacao, " +
  "valor_produtos, valor_frete, valor_seguro, valor_desconto, valor_outros, valor_icms, valor_icms_st, valor_ipi, valor_pis, valor_cofins, valor_total, " +
  "frete_modalidade, transportador_nome, transportador_documento, veiculo_placa, veiculo_uf, peso_liquido_kg, peso_bruto_kg, volumes, origem";

/** Linha de `nota_fiscal` lida para conferir com o arquivo. */
export interface NotaRepetida extends NotaGravada {
  id: string;
  origem?: string | null;
  obra_id: string;
  numero: string;
  fornecedor_id: string | null;
}

/**
 * Nota que o arquivo repete, na ordem: (1) mesma chave de acesso no cliente; (2) mesmo número e CNPJ do emitente na obra;
 * (3) mesmo número na obra com CNPJ vazio (nota digitada à mão). A RLS só mostra o que a pessoa vê. Erro de leitura lança:
 * "não achei" só vale quando o banco respondeu.
 */
export async function buscarNotaRepetida(
  obraId: string,
  q: { chave: string | null; numero: string | null; cnpj: string | null }
): Promise<{ nota: NotaRepetida; criterio: CriterioRepetida } | null> {
  const supabase = await createServerClient();
  // Mais de uma linha pode casar (zeros à esquerda): vêm da mais antiga para a mais nova, nunca `maybeSingle`.
  const ler = async (filtrar: (b: any) => any): Promise<NotaRepetida[]> => {
    const { data, error } = await filtrar(supabase.from("nota_fiscal").select(COLUNAS_NOTA_GRAVADA))
      .order("criado_em", { ascending: true })
      .limit(50);
    if (error) throw error;
    return (data ?? []) as NotaRepetida[];
  };
  // Número só de dígitos casa com a nota gravada mesmo com zeros à esquerda ("000123" = "123"); senão, igualdade exata.
  // A expressão só é montada com dígitos, nunca com texto livre.
  const comNumero = (b: any) => {
    const n = q.numero as string;
    return /^\d+$/.test(n) ? b.filter("numero", "match", `^0*${n.replace(/^0+(?=\d)/, "")}$`) : b.eq("numero", n);
  };

  if (q.chave) {
    const [nota] = await ler((b) => b.eq("chave_acesso", q.chave));
    if (nota) return { nota, criterio: "chave" };
  }
  if (q.numero && q.cnpj) {
    const [nota] = await ler((b) => comNumero(b.eq("obra_id", obraId)).eq("emitente_cnpj", q.cnpj));
    if (nota) return { nota, criterio: "numero_cnpj" };
  }
  if (q.numero) {
    const candidatas = await ler((b) => comNumero(b.eq("obra_id", obraId)).is("emitente_cnpj", null));
    for (const nota of candidatas) {
      // Nota digitada de OUTRO fornecedor (CNPJ cadastrado diferente do emitente do arquivo) não é a mesma nota.
      if (q.cnpj && nota.fornecedor_id) {
        const { data, error } = await supabase.from("fornecedor").select("cnpj").eq("id", nota.fornecedor_id).maybeSingle();
        if (error) throw error;
        const cnpjDele = soDigitos((data as { cnpj: string | null } | null)?.cnpj);
        if (cnpjDele && cnpjDele !== q.cnpj) continue;
      }
      return { nota, criterio: "numero_sem_cnpj" };
    }
  }
  return null;
}

const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const nomeComparavel = (s: string) => semAcento(s).replace(/\s+/g, " ").trim();

/** Fornecedor ativo do cliente: pelo CNPJ (com ou sem máscara) e, na falta, pelo nome do emitente. Erro de leitura lança. */
export async function acharFornecedor(cnpj: string | null, nome: string | null): Promise<{ id: string; nome: string } | null> {
  if (!cnpj && !nome) return null;
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("fornecedor").select("id, nome, cnpj").eq("ativo", true);
  if (error) throw error;
  const todos = (data ?? []) as { id: string; nome: string; cnpj: string | null }[];
  const achado =
    (cnpj ? todos.find((f) => soDigitos(f.cnpj) === cnpj) : undefined) ??
    (nome ? todos.find((f) => nomeComparavel(f.nome) === nomeComparavel(nome)) : undefined);
  return achado ? { id: achado.id, nome: achado.nome } : null;
}

/** Cadastra o emitente como fornecedor do cliente (nome = razão social do arquivo). */
export async function criarFornecedorDoEmitente(cnpj: string | null, nome: string): Promise<{ id: string } | { error: string }> {
  const r = await createFornecedor({ nome: nome.slice(0, 200), cnpj, ativo: true } as Parameters<typeof createFornecedor>[0]);
  return r.id ? { id: r.id } : { error: r.error ?? "Não foi possível cadastrar o fornecedor do emitente." };
}

export type TabelaReferencia = "ligante" | "usina" | "tanque_ligante" | "local_entrega" | "fornecedor";

/** Dos `ids`, os que a pessoa consegue ler (pela RLS). Id que não volta não é dela. Erro de leitura lança. */
export async function idsLegiveis(tabela: TabelaReferencia, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const supabase = await createServerClient();
  const { data, error } = await supabase.from(tabela).select("id").in("id", ids);
  if (error) throw error;
  return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
}

/**
 * Dos `ids`, os que pertencem à obra. Tanque e local de entrega têm `obra_id`; a usina atende a obra pelo vínculo `usina_obra`
 * (0127; o `usina.obra_id` da 0001 é legado e pode ser nulo). Ligante e fornecedor são do cliente, sem obra: não passam aqui.
 * Erro de leitura lança.
 */
export async function idsDaObra(tabela: "usina" | "tanque_ligante" | "local_entrega", ids: string[], obraId: string): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const supabase = await createServerClient();
  if (tabela === "usina") {
    const { data, error } = await supabase.from("usina_obra").select("usina_id").eq("obra_id", obraId).in("usina_id", ids);
    if (error) throw error;
    return new Set(((data ?? []) as { usina_id: string }[]).map((r) => r.usina_id));
  }
  const { data, error } = await supabase.from(tabela).select("id").eq("obra_id", obraId).in("id", ids);
  if (error) throw error;
  return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
}

/** Frase do banco que pode ir à tela: SQLSTATE 22023 (entrada inválida), escrita pela nossa função (maiúscula e ponto final). */
function fraseDaFuncao(err: ErroBancoEntrada): string | null {
  const m = err.message?.trim();
  return err.code === "22023" && m && /^\p{Lu}.*\.$/su.test(m) ? m : null;
}

/**
 * Chama `nota_fiscal_gravar_arquivo` (tudo ou nada). Erro por SQLSTATE: 23505 = nota (ou item) repetida; 42501 e P0002 = mesma
 * frase de recusa, sem dizer se a nota existe; OB001 = obra parada.
 */
export async function gravarNotaArquivo(
  p: Record<string, unknown>,
  acao: AcaoArquivoNfe
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("nota_fiscal_gravar_arquivo", { p });
  if (!error && typeof data === "string") return { ok: true, id: data };
  logger.warn({ err: error }, "[nfe.gravarNotaArquivo]");
  const e: ErroBancoEntrada = error ?? { message: "resposta sem id" };
  if (acao === "completar" && e.code === "P0002") return { ok: false, error: MSG_COMPLETAR_RECUSADO };
  const frase = fraseDaFuncao(e);
  if (frase) return { ok: false, error: frase };
  return {
    ok: false,
    error: mensagemErroBanco(e, {
      rls: acao === "completar" ? MSG_COMPLETAR_RECUSADO : "Seu papel nesta obra não grava nota fiscal.",
      duplicado:
        acao === "criar"
          ? MSG_NOTA_JA_LANCADA
          : "Os itens (ou a chave de acesso) deste arquivo já constam em uma nota. Nada foi alterado.",
      checagem: "Algum campo tem um formato que o banco não aceita. Confira os valores e tente de novo.",
      referencia: "Ligante, fornecedor, usina, tanque ou local de entrega não existe mais. Atualize a página e tente de novo.",
      padrao: "Não foi possível gravar a nota. Nada foi alterado; tente de novo. Se continuar, avise o suporte.",
    }),
  };
}

/**
 * Sobe o arquivo original para `nfe-anexos`, antes de a nota existir (a função do banco é quem cria o id). A pasta da nota é um
 * sorteio; o anexo aponta para a nota depois (`registrarAnexoOriginal`). O tipo é o detectado pelo conteúdo, não o do navegador.
 */
export async function enviarOriginalNfe(p: {
  tenantId: string;
  obraId: string;
  bytes: Uint8Array;
  nome: string;
  mime: string;
}): Promise<{ path: string } | { error: string }> {
  const supabase = await createServerClient();
  const path = `${p.tenantId}/${p.obraId}/${randomUUID()}/${nomeSeguro(p.nome)}`;
  const { error } = await supabase.storage.from("nfe-anexos").upload(path, p.bytes, { cacheControl: "3600", upsert: false, contentType: p.mime });
  if (error) {
    logger.warn({ err: error }, "[nfe.enviarOriginalNfe]");
    return { error: translateStorageError(error.message) };
  }
  return { path };
}

/** Tira do storage o arquivo enviado quando a gravação falha. Melhor esforço: falha só vai para o log. */
export async function removerOriginalNfe(path: string): Promise<void> {
  try {
    const supabase = await createServerClient();
    const { error } = await supabase.storage.from("nfe-anexos").remove([path]);
    if (error) logger.warn({ err: error, path }, "[nfe.removerOriginalNfe]");
  } catch (e) {
    logger.warn({ err: e, path }, "[nfe.removerOriginalNfe]");
  }
}

/** Liga o arquivo já enviado à nota gravada (tabela `anexo`, como o PDF de hoje). */
export async function registrarAnexoOriginal(p: {
  tenantId: string;
  obraId: string;
  notaId: string;
  userId: string;
  path: string;
  nome: string;
  mime: string;
  tamanho: number;
}): Promise<boolean> {
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("anexo")
    .insert({
      tenant_id: p.tenantId,
      obra_id: p.obraId,
      entidade_tipo: "nota_fiscal",
      entidade_id: p.notaId,
      storage_key: p.path,
      nome_arquivo: p.nome,
      mime: p.mime,
      tamanho_bytes: p.tamanho,
      criado_por: p.userId,
    })
    .select("id")
    .single();
  if (error) logger.warn({ err: error }, "[nfe.registrarAnexoOriginal]");
  return !error;
}

// ----------------------------------------------------------------------------
// Detalhe da nota lida de arquivo (tela, tarefa 5)
// ----------------------------------------------------------------------------

const numOuNulo = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
const txtOuNulo = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const COLUNAS_ARQUIVO =
  "origem, chave_acesso, serie, modelo, emitente_cnpj, emitente_nome, data_emissao, natureza_operacao, " +
  "valor_produtos, valor_frete, valor_seguro, valor_desconto, valor_outros, valor_icms, valor_icms_st, valor_ipi, valor_pis, valor_cofins, valor_total, " +
  "frete_modalidade, transportador_nome, transportador_documento, veiculo_placa, veiculo_uf, peso_liquido_kg, peso_bruto_kg, volumes";

/** Campos da nota que só o arquivo traz (documento, impostos, transporte, origem). `null` = a leitura falhou ou a nota não é visível. */
export async function getNfeArquivoDados(id: string, obraId: string): Promise<NfeArquivoDados | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("nota_fiscal").select(COLUNAS_ARQUIVO).eq("id", id).eq("obra_id", obraId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[nfe.getNfeArquivoDados]");
    return null;
  }
  if (!data) return null;
  const r = data as unknown as Record<string, unknown>;
  return {
    origem: txtOuNulo(r.origem) ?? "manual",
    chave_acesso: txtOuNulo(r.chave_acesso),
    serie: txtOuNulo(r.serie),
    modelo: txtOuNulo(r.modelo),
    emitente_cnpj: txtOuNulo(r.emitente_cnpj),
    emitente_nome: txtOuNulo(r.emitente_nome),
    data_emissao: txtOuNulo(r.data_emissao),
    natureza_operacao: txtOuNulo(r.natureza_operacao),
    valor_produtos: numOuNulo(r.valor_produtos),
    valor_frete: numOuNulo(r.valor_frete),
    valor_seguro: numOuNulo(r.valor_seguro),
    valor_desconto: numOuNulo(r.valor_desconto),
    valor_outros: numOuNulo(r.valor_outros),
    valor_icms: numOuNulo(r.valor_icms),
    valor_icms_st: numOuNulo(r.valor_icms_st),
    valor_ipi: numOuNulo(r.valor_ipi),
    valor_pis: numOuNulo(r.valor_pis),
    valor_cofins: numOuNulo(r.valor_cofins),
    valor_total: numOuNulo(r.valor_total),
    frete_modalidade: txtOuNulo(r.frete_modalidade),
    transportador_nome: txtOuNulo(r.transportador_nome),
    transportador_documento: txtOuNulo(r.transportador_documento),
    veiculo_placa: txtOuNulo(r.veiculo_placa),
    veiculo_uf: txtOuNulo(r.veiculo_uf),
    peso_liquido_kg: numOuNulo(r.peso_liquido_kg),
    peso_bruto_kg: numOuNulo(r.peso_bruto_kg),
    volumes: numOuNulo(r.volumes),
  };
}

/** Itens da nota, na ordem do documento. Lista vazia em erro de leitura (a tela só esconde o bloco). */
export async function listItensByNf(nfId: string): Promise<NfeItemNota[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("nota_fiscal_item")
    .select("id, numero_item, codigo, descricao, ncm, cfop, unidade, quantidade, valor_unitario, valor_total, valor_icms, valor_ipi, valor_pis, valor_cofins")
    .eq("nota_fiscal_id", nfId)
    .order("numero_item", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[nfe.listItensByNf]");
    return [];
  }
  return (data ?? []).map((row) => {
    const r = row as unknown as Record<string, unknown>;
    return {
      id: r.id as string,
      numero_item: Number(r.numero_item),
      codigo: txtOuNulo(r.codigo),
      descricao: txtOuNulo(r.descricao),
      ncm: txtOuNulo(r.ncm),
      cfop: txtOuNulo(r.cfop),
      unidade: txtOuNulo(r.unidade),
      quantidade: numOuNulo(r.quantidade),
      valor_unitario: numOuNulo(r.valor_unitario),
      valor_total: numOuNulo(r.valor_total),
      valor_icms: numOuNulo(r.valor_icms),
      valor_ipi: numOuNulo(r.valor_ipi),
      valor_pis: numOuNulo(r.valor_pis),
      valor_cofins: numOuNulo(r.valor_cofins),
    };
  });
}
