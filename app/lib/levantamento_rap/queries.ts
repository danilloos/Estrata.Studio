import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { attachFoto } from "@/lib/anexo/queries";
import type { LevantamentoInsertPayload } from "./schema";

/**
 * Queries server-only do Levantamento de RAP (cubagem) — T-113.B.
 *
 * `createLevantamento` é o primeiro caminho de escrita de `levantamento_rap`
 * (existia desde 0004 sem form/RPC/seed). RLS (`levant_write`, 0011) já
 * exige tenant+obra do usuário — sem RPC/security definer, insert direto
 * como `createNfe`/`createLote`.
 */

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado: você não tem permissão nesta obra.",
  checagem: "O banco recusou o levantamento: a pilha pode ter sido cancelada. Atualize a página.",
  padrao: "Falha ao salvar o levantamento. Tente novamente; se persistir, contate o suporte.",
};

export async function createLevantamento(
  payload: LevantamentoInsertPayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("levantamento_rap")
    .insert({
      tenant_id: tenantId,
      obra_id: payload.obra_id,
      pilha_id: payload.pilha_id,
      data: payload.data,
      volume_m3: payload.volume_m3,
      densidade: payload.densidade,
      forma_levantamento: payload.forma_levantamento,
      contaminacao: payload.contaminacao,
      observacao: payload.observacao,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[levantamento_rap.createLevantamento]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: data.id as string };
}

// ---------------------------------------------------------------------------
// Fotos — `anexo` polimórfico (entidade_tipo='levantamento_rap'), wrapper
// fino sobre `lib/anexo/queries.ts` (dedup com `pilha` T-110 e `trecho` T-66).
// ---------------------------------------------------------------------------

export async function attachLevantamentoFoto(params: {
  levantamentoId: string;
  obraId: string;
  file: File;
  /** Identificador do envio (gerado no aparelho). O segundo envio igual devolve o mesmo anexo. */
  envioId?: string;
}): Promise<{ id?: string; error?: string }> {
  return attachFoto({
    entidadeTipo: "levantamento_rap",
    entidadeId: params.levantamentoId,
    obraId: params.obraId,
    file: params.file,
    envioId: params.envioId,
  });
}
