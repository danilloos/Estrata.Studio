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

const MSG_LEITURA = "Não foi possível carregar o histórico de reaberturas. Atualize a página.";
const TABELA = "testemunho_reabertura";
const COLUNAS = "id, reaberto_em, motivo, extraido_em_antigo, tapado_em_antigo, reaberto_por";
/** Lista curta: as reaberturas mais novas do testemunho. */
const LIMITE_LINHAS = 20;
const SEM_USUARIO = "Usuário removido";
const NOME_INDISPONIVEL = "Nome indisponível";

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

export interface ReaberturaLinha {
  id: string;
  reabertoEm: string;
  motivo: string;
  extraidoEmAntigo: string;
  tapadoEmAntigo: string | null;
  reabertoPor: string;
}

export type LeituraReaberturas = { ok: true; linhas: ReaberturaLinha[] } | { ok: false; error: string };

type LinhaBanco = {
  id: string;
  reaberto_em: string;
  motivo: string;
  extraido_em_antigo: string;
  tapado_em_antigo: string | null;
  reaberto_por: string | null;
};

/** Reaberturas do testemunho, as mais novas primeiro, com o nome de quem reabriu. Leitura que falha é erro, nunca "nenhuma". */
export async function listarReaberturas(sondagemId: string): Promise<LeituraReaberturas> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from(TABELA)
    .select(COLUNAS)
    .eq("sondagem_id", sondagemId)
    .order("reaberto_em", { ascending: false })
    .limit(LIMITE_LINHAS);
  if (error) {
    logger.warn({ err: error }, "[testemunho.listarReaberturas]");
    return { ok: false, error: MSG_LEITURA };
  }
  const linhas = (data ?? []) as LinhaBanco[];
  const ids = [...new Set(linhas.map((l) => l.reaberto_por).filter((v): v is string => Boolean(v)))];
  const nomes = new Map<string, string>();
  let nomesFalharam = false;
  if (ids.length > 0) {
    const r = await supabase.from("app_user").select("id, nome").in("id", ids);
    if (r.error) {
      logger.warn({ err: r.error }, "[testemunho.listarReaberturas.nomes]");
      nomesFalharam = true;
    }
    for (const u of (r.data ?? []) as { id: string; nome: string | null }[]) if (u.nome) nomes.set(u.id, u.nome);
  }
  return {
    ok: true,
    linhas: linhas.map((l) => ({
      id: l.id,
      reabertoEm: l.reaberto_em,
      motivo: l.motivo,
      extraidoEmAntigo: l.extraido_em_antigo,
      tapadoEmAntigo: l.tapado_em_antigo,
      reabertoPor: !l.reaberto_por ? SEM_USUARIO : (nomes.get(l.reaberto_por) ?? (nomesFalharam ? NOME_INDISPONIVEL : SEM_USUARIO)),
    })),
  };
}
