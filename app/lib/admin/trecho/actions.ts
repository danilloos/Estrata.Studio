"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase-admin";
import { createServerClient } from "@/lib/supabase-server";
import { mensagemErroBanco } from "@/lib/db/erro";
import { logger } from "@/lib/logger";
import { NEGADO, type AdminActionState } from "../_shared";
import { confirmarLocalizacaoSchema, descreverBloqueio } from "./schema";

/**
 * Actions da tela `/admin/trechos` (T-281).
 *
 * Quem pode: `podeAdministrar` (mesma função do botão e da página; CLAUDE.md
 * SEC-5 item 4). O alvo é conferido com o client de RLS antes de qualquer
 * escrita.
 *
 * Conexão: `recalcularTrechosAction` e `dividirObraAction` chamam funções que
 * só o dono do banco executa (`obra_hierarquia_recalcular`,
 * `obra_dividir_por_th`; revogadas de authenticated) — vão pela conexão direta
 * (`createAdminClient`, SEC-3). Corrigir ou desfazer a obra principal de um
 * acesso é escrita comum de admin: vai pela sessão do usuário, e o gatilho do
 * banco (`trg_obra_principal_valida`) recusa alvo inválido. Só o recálculo dos
 * vínculos do "voltar ao automático" (`acesso_vincular`, só dono) usa a
 * conexão direta.
 */

const uuid = z.string().guid();

const FRASES_VINCULO = {
  rls: "Sem permissão para alterar este acesso.",
  checagem: "A obra principal precisa ser uma obra ativa que não seja acesso.",
  referencia: "A obra principal precisa ser da mesma concessão do acesso.",
  padrao: "Não foi possível salvar a obra principal. Tente de novo; se persistir, contate o suporte.",
} as const;

/** Lê a obra pelo client de RLS; nulo = não existe ou não é deste cliente. */
async function lerObra(obraId: string): Promise<{ id: string; projeto_id: string } | null> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("obra").select("id, projeto_id").eq("id", obraId).maybeSingle();
  return (data as { id: string; projeto_id: string } | null) ?? null;
}

export async function recalcularTrechosAction(
  projetoId: string
): Promise<AdminActionState & { trechos?: number; acessos?: number }> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!uuid.safeParse(projetoId).success) return NEGADO;

  const supabase = await createServerClient();
  const { data: projeto } = await supabase.from("projeto").select("id").eq("id", projetoId).maybeSingle();
  if (!projeto) return NEGADO;

  const { data, error } = await createAdminClient().rpc("obra_hierarquia_recalcular", { p_projeto: projetoId });
  if (error) {
    logger.error({ err: error, projetoId }, "[admin.recalcularTrechosAction]");
    return { ok: false, error: "Não foi possível recalcular agora. Tente de novo; se persistir, contate o suporte." };
  }
  const r = (data ?? {}) as { trechos_homogeneos?: number; acessos_vinculados?: number };
  revalidatePath("/admin/trechos");
  return { ok: true, trechos: Number(r.trechos_homogeneos) || 0, acessos: Number(r.acessos_vinculados) || 0 };
}

export async function dividirObraAction(obraId: string): Promise<AdminActionState & { pedacos?: number }> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!uuid.safeParse(obraId).success) return NEGADO;

  const obra = await lerObra(obraId);
  if (!obra) return NEGADO;

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("obra_dividir_por_th", { p_obras: [obraId] });
  if (error) {
    logger.error({ err: error, obraId }, "[admin.dividirObraAction]");
    return { ok: false, error: "Não foi possível dividir a obra. Tente de novo; se persistir, contate o suporte." };
  }

  const linha = (data as { resultado: string; novas: string[] | null }[] | null)?.[0];
  const resultado = linha?.resultado ?? "";
  if (resultado === "dividida") {
    // Os acessos podem ter mudado de obra principal com a divisão.
    const { error: erroRecalculo } = await admin.rpc("obra_hierarquia_recalcular", { p_projeto: obra.projeto_id });
    if (erroRecalculo) logger.warn({ err: erroRecalculo, obraId }, "[admin.dividirObraAction] recalcular");
    revalidatePath("/admin/trechos");
    revalidatePath("/obras");
    return { ok: true, pedacos: linha?.novas?.length ?? 0 };
  }
  if (resultado.startsWith("bloqueada:")) {
    return { ok: false, error: `A obra não pode ser dividida automaticamente. ${descreverBloqueio(resultado).join(" ")}` };
  }
  if (resultado === "excluida_da_regra") {
    return { ok: false, error: "Esta obra fica inteira por regra (obra de todo o sistema rodoviário, sem tipo)." };
  }
  return { ok: false, error: "Esta obra não atravessa mais de um trecho homogêneo." };
}

export async function definirObraPrincipalAction(acessoId: string, obraId: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!uuid.safeParse(acessoId).success || !uuid.safeParse(obraId).success) return NEGADO;

  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .update({ obra_principal_id: obraId, obra_principal_manual: true })
    .eq("id", acessoId)
    .select("id");
  if (error) {
    logger.warn({ err: error, acessoId, obraId }, "[admin.definirObraPrincipalAction]");
    return { ok: false, error: mensagemErroBanco(error, FRASES_VINCULO) };
  }
  // A RLS não devolve erro quando filtra: nenhuma linha alterada = sem permissão.
  if (!data || data.length === 0) return NEGADO;

  revalidatePath("/admin/trechos");
  return { ok: true };
}

export async function voltarAoAutomaticoAction(acessoId: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!uuid.safeParse(acessoId).success) return NEGADO;

  const acesso = await lerObra(acessoId);
  if (!acesso) return NEGADO;

  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .update({ obra_principal_manual: false })
    .eq("id", acessoId)
    .select("id");
  if (error) {
    logger.warn({ err: error, acessoId }, "[admin.voltarAoAutomaticoAction]");
    return { ok: false, error: mensagemErroBanco(error, FRASES_VINCULO) };
  }
  if (!data || data.length === 0) return NEGADO;

  const { error: erroVinculo } = await createAdminClient().rpc("acesso_vincular", { p_projeto: acesso.projeto_id });
  if (erroVinculo) {
    logger.error({ err: erroVinculo, acessoId }, "[admin.voltarAoAutomaticoAction] acesso_vincular");
    return {
      ok: false,
      error: 'A correção manual foi retirada, mas não foi possível recalcular agora. Use "Recalcular a partir da malha".',
    };
  }

  revalidatePath("/admin/trechos");
  return { ok: true };
}

const FRASES_LOCALIZACAO = {
  rls: "Sem permissão para confirmar a localização deste acesso.",
  checagem: "Informe a data (até hoje) e a referência do estudo de tráfego.",
  padrao: "Não foi possível confirmar agora. Tente de novo; se persistir, contate o suporte.",
} as const;

const FRASES_PROVISORIA = {
  rls: "Sem permissão para alterar a localização deste acesso.",
  padrao: "Não foi possível voltar para provisória agora. Tente de novo; se persistir, contate o suporte.",
} as const;

/**
 * Confirma a localização de um acesso (T-282, DECISÃO-133). Escrita comum de admin, pela sessão do usuário
 * (policy `obra_update`): o gatilho `obra_localizacao_valida` confere data e referência e grava quem e quando
 * a partir da sessão. O app nunca envia esses dois campos.
 */
export async function confirmarLocalizacaoAction(acessoId: string, dados: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!uuid.safeParse(acessoId).success) return NEGADO;

  const parsed = confirmarLocalizacaoSchema.safeParse(dados);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0] ?? "estudo_ref")] ??= i.message;
    return { ok: false, error: Object.values(fieldErrors)[0], fieldErrors };
  }

  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .update({
      localizacao_estado: "confirmada",
      localizacao_estudo_data: parsed.data.estudo_data,
      localizacao_estudo_ref: parsed.data.estudo_ref,
    })
    .eq("id", acessoId)
    .select("id");
  if (error) {
    logger.warn({ err: error, acessoId }, "[admin.confirmarLocalizacaoAction]");
    return { ok: false, error: mensagemErroBanco(error, FRASES_LOCALIZACAO) };
  }
  if (!data || data.length === 0) return NEGADO;

  revalidatePath("/admin/trechos");
  return { ok: true };
}

/** Volta um acesso confirmado para provisória; a auditoria guarda a confirmação anterior (Ruling 4). */
export async function voltarParaProvisoriaAction(acessoId: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!uuid.safeParse(acessoId).success) return NEGADO;

  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .update({ localizacao_estado: "provisoria" })
    .eq("id", acessoId)
    .select("id");
  if (error) {
    logger.warn({ err: error, acessoId }, "[admin.voltarParaProvisoriaAction]");
    return { ok: false, error: mensagemErroBanco(error, FRASES_PROVISORIA) };
  }
  if (!data || data.length === 0) return NEGADO;

  revalidatePath("/admin/trechos");
  return { ok: true };
}
