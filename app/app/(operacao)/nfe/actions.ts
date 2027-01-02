"use server";

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import {
  GRAVAR_ARQUIVO_NFE_SCHEMA,
  NFE_FORM_SCHEMA,
  type AnaliseArquivoNfe,
  type GravarArquivoNfeResultado,
} from "@/lib/nfe/schema";
import { createNfe, attachNfePdf } from "@/lib/nfe/queries";
import { lerPedidosEmAberto } from "@/lib/ligante_conta/queries";
import { analisarArquivoNfe, gravarArquivoNfe } from "@/lib/nfe/arquivo/importar";
import { PDF_MAX_BYTES } from "@/lib/nfe/arquivo/leitura";
import { parseFormNumber } from "@/lib/form/parse-form-value";
import { fieldErrorsFirstOf } from "@/lib/form/field-errors";

/**
 * Server Action — criar NF-e (T-11 / T-O0).
 *
 * Fluxo:
 *   1. requireActiveObra → obraId (cookie)
 *   2. requireUser → user.id (para buscar tenant_id em createNfe)
 *   3. zod valida formData (campos da NF)
 *   4. validateUpload valida o PDF (size + magic bytes) — T-11.3
 *   5. createNfe → { id } | { error }
 *   6. Se anexo PDF veio e createNfe OK → attachNfePdf
 *   7. revalidatePath("/nfe")
 *
 * Unicidade: `(obra_id, numero)` é único desde T-O0 (migration 0011 renomeou
 * a constraint `uq_nf_obra_numero`). Tentar inserir duplicata falha e é
 * traduzida para o usuário via `translatePgError` em queries.ts.
 *
 * Validação de upload (T-11.3): o bucket `nfe-anexos` também impõe
 * `file_size_limit=10MB` + `allowed_mime_types=['application/pdf']` no DB,
 * mas a action valida antes para rejeitar cedo (antes de criar a NF) e dar
 * erro pt-BR claro — defesa em profundidade (DB é última linha).
 *
 * Retorno para o useFormState:
 *   { ok: true } | { ok: false, error, fieldErrors }
 */

export type CreateNfeState =
  | { ok: true; nfId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function createNfeAction(
  _prev: CreateNfeState,
  formData: FormData
): Promise<CreateNfeState> {
  // 1. Contexto server-side
  const user = await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  // 2. Extrai valores do FormData (File vem em "anexo")
  const raw = {
    numero: String(formData.get("numero") ?? "").trim(),
    data_nf: String(formData.get("data_nf") ?? "").trim(),
    pedido_id: String(formData.get("pedido_id") ?? "").trim(),
    quantidade_t: parseFormNumber(formData.get("quantidade_t")),
    fornecedor_id: String(formData.get("fornecedor_id") ?? "").trim(),
    local_entrega_id: String(formData.get("local_entrega_id") ?? "").trim(),
    tanque_id: String(formData.get("tanque_id") ?? "").trim(),
    data_chegada: String(formData.get("data_chegada") ?? "").trim(),
    valor_unitario: parseFormNumber(formData.get("valor_unitario")),
    ensaios: String(formData.get("ensaios") ?? "").trim(),
    observacao: String(formData.get("observacao") ?? "").trim(),
  };

  // 3. Validação zod
  const parsed = NFE_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFirstOf(parsed.error.issues);
    return { ok: false, fieldErrors, error: "Verifique os campos destacados." };
  }

  // 4. Validação do PDF (se veio) — T-11.3
  //    Antes do insert: se o PDF for inválido, a NF não é criada (UX clara).
  //    O bucket também impõe essas regras no DB (migration 0009), mas aqui
  //    rejeitamos cedo para dar erro pt-BR específico e não criar NF órfã.
  const file = formData.get("anexo");
  if (file instanceof File && file.size > 0 && file.name) {
    const v = await validateUpload(file);
    if (!v.ok) {
      return {
        ok: false,
        fieldErrors: { anexo: v.error },
        error: v.error,
      };
    }
  }

  // 5. O pedido tem de estar em aberto para o fornecedor escolhido (o banco confere de novo; aqui a frase sai antes de criar).
  const { fornecedor_id: fornecedorId, ...dados } = parsed.data;
  const pedidos = await lerPedidosEmAberto(obraId, [fornecedorId]);
  if (!pedidos.ok) return { ok: false, error: pedidos.error };
  if (!pedidos.pedidos.some((p) => p.id === dados.pedido_id)) {
    const error = "Escolha um pedido em aberto deste fornecedor.";
    return { ok: false, error, fieldErrors: { pedido_id: error } };
  }

  // 6. Cria a NF-e ligada ao pedido
  const supabase = await createServerClient();
  const { data: appUser } = await supabase
    .from("app_user")
    .select("tenant_id")
    .eq("id", user.id)
    .maybeSingle();

  if (!appUser?.tenant_id) {
    return { ok: false, error: "Sessão inválida (sem tenant). Faça login novamente." };
  }

  const created = await createNfe(obraId, {
    ...dados,
    local_entrega_id: dados.local_entrega_id ?? null,
    tanque_id: dados.tanque_id ?? null,
    data_chegada: dados.data_chegada ?? null,
    valor_unitario: dados.valor_unitario ?? null,
    ensaios: dados.ensaios ?? null,
    observacao: dados.observacao ?? null,
  });

  if (created.error || !created.id) {
    return { ok: false, error: created.error ?? "Falha ao criar NF-e." };
  }

  // 7. Upload PDF (se veio) — já validado no passo 4
  if (file instanceof File && file.size > 0 && file.name) {
    const attached = await attachNfePdf({
      nfId: created.id,
      obraId,
      tenantId: appUser.tenant_id,
      file,
    });
    if (attached.error) {
      // NF foi criada; anexo falhou — não damos rollback (registro fica sem
      // PDF; usuário pode anexar depois via T-12 detalhe).
      return {
        ok: true,
        nfId: created.id,
      };
    }
  }

  // 8. Revalida lista
  revalidatePath("/nfe");
  return { ok: true, nfId: created.id };
}

/**
 * Valida anexo PDF antes do upload (T-11.3).
 *
 * Defesa em profundidade: o bucket `nfe-anexos` também impõe essas regras
 * no DB (migration 0009 — `file_size_limit=10MB`,
 * `allowed_mime_types=['application/pdf']`), mas a validação na action:
 *   - rejeita cedo (antes de criar a NF — evita registro órfão);
 *   - dá mensagem pt-BR específica (Storage API devolve erro em inglês);
 *   - captura o caso "HTML renomeado para .pdf com `Content-Type: application/pdf`"
 *     que passava pelo bucket antes do hardening — magic bytes não mentem.
 *
 * Retorna `{ ok: true }` ou `{ ok: false, error }` com mensagem pt-BR pronta
 * para surfacer como `fieldErrors.anexo` + `error` top-level no form.
 */
export async function validateUpload(
  file: File
): Promise<{ ok: true } | { ok: false; error: string }> {
  // (a) Tamanho
  const MAX = 10 * 1024 * 1024; // 10 MB — alinhado com migration 0009
  if (file.size > MAX) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    return {
      ok: false,
      error: `Arquivo excede o limite de 10 MB (recebido ${mb} MB).`,
    };
  }

  // (b) Magic bytes — primeiros 4 bytes devem ser %PDF (0x25 0x50 0x44 0x46)
  const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (
    header[0] !== 0x25 ||
    header[1] !== 0x50 ||
    header[2] !== 0x44 ||
    header[3] !== 0x46
  ) {
    return {
      ok: false,
      error: "Arquivo não é um PDF válido (assinatura %PDF ausente).",
    };
  }

  return { ok: true };
}

// ----------------------------------------------------------------------------
// Nota por arquivo (XML ou PDF) — migration 0274
// ----------------------------------------------------------------------------

const MSG_SEM_ARQUIVO = "Escolha o arquivo da nota (XML ou PDF).";
const MSG_ARQUIVO_GRANDE = "O arquivo passa de 8 MB. Envie o XML da nota ou um PDF menor.";

/** Texto de um campo do formulário; campo ausente ou arquivo vira `undefined`. */
const campo = (f: FormData, nome: string): string | undefined => {
  const v = f.get(nome);
  return typeof v === "string" ? v : undefined;
};

/**
 * Arquivo do formulário (campo `arquivo`), já com o teto de tamanho conferido antes de ler o conteúdo. A obra vem do cookie
 * validado no servidor, nunca do formulário; escrever vale por `podeEscrever` e o banco confere de novo.
 */
async function lerEntradaArquivo(formData: FormData): Promise<{ bytes: Buffer; nome: string } | { error: string }> {
  const arquivo = formData.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { error: MSG_SEM_ARQUIVO };
  if (arquivo.size > PDF_MAX_BYTES) return { error: MSG_ARQUIVO_GRANDE };
  return { bytes: Buffer.from(await arquivo.arrayBuffer()), nome: arquivo.name };
}

/**
 * Lê um arquivo de nota (XML ou PDF), acha a nota repetida e o fornecedor e devolve a linha da lista de conferência. Não grava.
 * Um arquivo por chamada: a tela envia em fila.
 */
export async function analisarArquivoNfeAction(formData: FormData): Promise<AnaliseArquivoNfe> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever(obraId))) return { ok: false, error: SO_CONSULTA };
  const e = await lerEntradaArquivo(formData);
  if ("error" in e) return { ok: false, error: e.error };
  return analisarArquivoNfe(obraId, e.bytes, e.nome);
}

/**
 * Grava a nota do arquivo. O arquivo é reenviado e relido; só o `hash` da conferência vale. `acao` = `criar` ou `completar`
 * (`nota_id` da nota existente). Além do arquivo: o que a pessoa escolheu (`pedido_id` ao criar, `tanque_id`,
 * `local_entrega_id`, `quantidade_t`, `destinatario_confirmado`) e o que digitou (`valor_unitario`, `data_chegada`, `observacao` e, onde o
 * arquivo não trouxe: `numero`, `data_nf`, `serie`, `chave_acesso`, `emitente_cnpj`, `emitente_nome`). "Recusar" não chama o servidor.
 */
export async function gravarArquivoNfeAction(formData: FormData): Promise<GravarArquivoNfeResultado> {
  const user = await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever(obraId))) return { ok: false, error: SO_CONSULTA };

  const parsed = GRAVAR_ARQUIVO_NFE_SCHEMA.safeParse({
    acao: campo(formData, "acao"),
    hash: campo(formData, "hash"),
    nota_id: campo(formData, "nota_id"),
    pedido_id: campo(formData, "pedido_id"),
    tanque_id: campo(formData, "tanque_id"),
    local_entrega_id: campo(formData, "local_entrega_id"),
    destinatario_confirmado: campo(formData, "destinatario_confirmado") === "true",
    quantidade_t: parseFormNumber(formData.get("quantidade_t")),
    valor_unitario: parseFormNumber(formData.get("valor_unitario")),
    data_chegada: campo(formData, "data_chegada"),
    observacao: campo(formData, "observacao"),
    numero: campo(formData, "numero"),
    data_nf: campo(formData, "data_nf"),
    serie: campo(formData, "serie"),
    chave_acesso: campo(formData, "chave_acesso"),
    emitente_cnpj: campo(formData, "emitente_cnpj"),
    emitente_nome: campo(formData, "emitente_nome"),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Verifique os campos." };

  const e = await lerEntradaArquivo(formData);
  if ("error" in e) return { ok: false, error: e.error };

  const r = await gravarArquivoNfe({ obraId, userId: user.id, bytes: e.bytes, nome: e.nome, valores: parsed.data });
  if (r.ok) revalidatePath("/nfe");
  return r;
}
