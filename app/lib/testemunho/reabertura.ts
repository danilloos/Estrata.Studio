import "server-only";
import { classificarErroBanco, mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";

/**
 * Reabrir um testemunho extraído por engano (migration 0232). Tudo pelo client com RLS: a função `testemunho_reabrir`
 * confere papel, concessão, peça em remessa e motivo dentro de uma transação, e guarda o histórico. Erro do banco é
 * classificado por SQLSTATE (`classificarErroBanco`); o módulo só escolhe a frase.
 */

/** Início da frase que o banco usa quando há peça em remessa (SQLSTATE 23514, igual ao das outras checagens). */
const PREFIXO_REMESSA = "Este testemunho tem peça em remessa";
const MSG_REMESSA = "Este testemunho está em um envio ao laboratório. Retire do envio antes de reabrir.";

const MSG_REABERTURA: MensagensErroBanco = {
  rls: "Só o gestor ou o administrador reabre um testemunho.",
  checagem: "Este testemunho ainda não está extraído ou o motivo é inválido. Atualize a página e confira.",
  sessao: "Entre de novo no sistema para reabrir.",
  funcao_inexistente: "A reabertura de testemunho ainda não está disponível neste banco. Peça a atualização do banco.",
  padrao: "Não foi possível reabrir o testemunho. Tente de novo.",
};

export type ResultadoReabertura = { ok: true } | { ok: false; error: string };

export async function reabrirTestemunho(sondagemId: string, motivo: string): Promise<ResultadoReabertura> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("testemunho_reabrir", { p_sondagem: sondagemId, p_motivo: motivo });
  if (error) {
    logger.warn({ err: error }, "[testemunho.reabrirTestemunho]");
    // Peça em remessa e as outras recusas de checagem têm o mesmo SQLSTATE; a frase do banco separa as duas.
    if (classificarErroBanco(error) === "checagem" && String(error.message ?? "").startsWith(PREFIXO_REMESSA)) return { ok: false, error: MSG_REMESSA };
    return { ok: false, error: mensagemErroBanco(error, MSG_REABERTURA) };
  }
  return { ok: true };
}

/** Concessão do testemunho, lida pela sessão (a RLS esconde o alheio). Sem linha, de outro tipo ou com erro: null. */
export async function projetoDoTestemunho(sondagemId: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("sondagem").select("projeto_id, tipo").eq("id", sondagemId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[testemunho.projetoDoTestemunho]");
    return null;
  }
  const s = data as { projeto_id?: string; tipo?: string } | null;
  return s && s.tipo === "testemunho" ? (s.projeto_id ?? null) : null;
}
