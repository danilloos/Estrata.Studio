import "server-only";
import { classificarErroBanco, mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import { lerPaginado, type ConsultaPaginavel } from "@/lib/db/paginar";
import type { DecisaoPeca, EventoTestemunho, TipoEvento } from "@/lib/domain/testemunho/laudo";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Decisão do gestor sobre a peça danificada, camada que não será ensaiada e correção de profundidade (migration 0246).
 * As duas primeiras são funções do banco, que conferem papel e situação numa transação; a tabela só acrescenta. Erro do
 * banco é classificado por SQLSTATE; o módulo só escolhe a frase.
 */

/** Ids por `.in()`: a lista vai na URL do serviço de dados. */
const LOTE_IN = 80;
const SEM_USUARIO = "Usuário removido";
const NOME_INDISPONIVEL = "Nome indisponível";

const MSG_DECISAO: MensagensErroBanco = {
  sessao: "Entre de novo no sistema para continuar.",
  funcao_inexistente: "A decisão sobre a peça ainda não está disponível neste banco. Peça a atualização do banco.",
  rls: "Só o gestor ou o administrador decide sobre a peça danificada.",
  duplicado: "Esta decisão já está registrada. Atualize a página.",
  checagem: "A decisão é inválida. Confira e tente de novo.",
  padrao: "Não foi possível registrar a decisão. Atualize a página e confira antes de tentar de novo.",
};
const MSG_CAMADA: MensagensErroBanco = {
  ...MSG_DECISAO,
  funcao_inexistente: "A marca de não ensaiar ainda não está disponível neste banco. Peça a atualização do banco.",
  rls: "Seu papel nesta concessão só consulta.",
  duplicado: "Esta camada já está marcada para não ensaiar. Atualize a página.",
  checagem: "A marca da camada é inválida. Confira e tente de novo.",
  padrao: "Não foi possível mudar a marca da camada. Atualize a página e confira antes de tentar de novo.",
};

/** Recusas com o mesmo SQLSTATE (23514): o início da frase do banco separa. */
export const FRASES_DECISAO: readonly (readonly [string, string])[] = [
  ["Escolha ensaiar assim mesmo", "Escolha ensaiar assim mesmo ou pedir nova extração."],
  ["Escreva o motivo da decisão", "Escreva o motivo da decisão, com até 500 caracteres."],
  ["O laboratório mudou o registro desta peça", "O laboratório mudou o registro desta peça. Atualize a página antes de decidir."],
  ["Só a peça que chegou danificada", "Só a peça que chegou danificada pede decisão. Atualize a página."],
];
export const FRASES_CAMADA: readonly (readonly [string, string])[] = [
  ["Só a camada de testemunho", "Só a camada de testemunho pode ser marcada para não ensaiar."],
  ["Escreva o motivo de não ensaiar", "Escreva o motivo de não ensaiar, com até 500 caracteres."],
  ["Esta camada não está marcada", "Esta camada não está marcada para não ensaiar. Atualize a página."],
  ["Esta camada já tem ensaio concluído", "Esta camada já tem ensaio com resultado. Atualize a página."],
];

type Cliente = Awaited<ReturnType<typeof createServerClient>>;
type Resultado = { ok: true } | { ok: false; error: string };

function recusa(error: ErroBancoEntrada, mensagens: MensagensErroBanco, frases: readonly (readonly [string, string])[], naoEncontrado: string): Resultado {
  if (error.code === "P0002") return { ok: false, error: naoEncontrado };
  const frase = classificarErroBanco(error) === "checagem" ? frases.find(([inicio]) => (error.message ?? "").startsWith(inicio)) : undefined;
  return { ok: false, error: frase ? frase[1] : mensagemErroBanco(error, mensagens) };
}

/** O gestor decide sobre o registro atual da peça danificada. Decidir também dá a ciência do aviso. */
export async function decidirPeca(recebimentoId: string, decisao: DecisaoPeca, motivo: string): Promise<Resultado> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("testemunho_decidir", { p_recebimento: recebimentoId, p_decisao: decisao, p_motivo: motivo });
  if (!error) return { ok: true };
  logger.warn({ err: error }, "[testemunho.decidirPeca]");
  return recusa(error, MSG_DECISAO, FRASES_DECISAO, "Registro não encontrado. Atualize a página.");
}

/** `ensaiar` falso marca a camada para não ensaiar, com motivo; verdadeiro desfaz a marca. */
export async function marcarCamadaEnsaiar(camadaId: string, ensaiar: boolean, motivo: string): Promise<Resultado> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("testemunho_camada_ensaiar", { p_camada: camadaId, p_ensaiar: ensaiar, p_motivo: motivo });
  if (!error) return { ok: true };
  logger.warn({ err: error }, "[testemunho.marcarCamadaEnsaiar]");
  return recusa(error, MSG_CAMADA, FRASES_CAMADA, "Camada não encontrada. Atualize a página.");
}

type EventoBanco = {
  id: string;
  numero: number | string;
  sondagem_id: string;
  tipo: TipoEvento;
  recebimento_id: string | null;
  camada_id: string | null;
  sufixo: string | null;
  motivo: string | null;
  de_antes: number | string | null;
  ate_antes: number | string | null;
  de_depois: number | string | null;
  ate_depois: number | string | null;
  por: string | null;
  em: string;
};

const intervalo = (de: number | string | null, ate: number | string | null) => (de === null || ate === null ? null : { de: Number(de), ate: Number(ate) });

/** Eventos dos testemunhos, na ordem de gravação. `por` ainda é o identificador do usuário (ver `lerNomes`). */
export async function lerEventos(supabase: Cliente, sondagemIds: readonly string[]): Promise<{ ok: true; eventos: EventoTestemunho[] } | { ok: false; error: unknown }> {
  const linhas: EventoBanco[] = [];
  for (let i = 0; i < sondagemIds.length; i += LOTE_IN) {
    const r = await lerPaginado<EventoBanco>(
      () =>
        supabase
          .from("testemunho_evento")
          .select("id, numero, sondagem_id, tipo, recebimento_id, camada_id, sufixo, motivo, de_antes, ate_antes, de_depois, ate_depois, por, em")
          .in("sondagem_id", sondagemIds.slice(i, i + LOTE_IN)) as unknown as ConsultaPaginavel,
      ["id"],
    );
    if (!r.ok) return { ok: false, error: r.error };
    linhas.push(...r.rows);
  }
  return {
    ok: true,
    eventos: linhas
      .map((l) => ({
        id: l.id,
        numero: Number(l.numero),
        tipo: l.tipo,
        sondagemId: l.sondagem_id,
        recebimentoId: l.recebimento_id,
        camadaId: l.camada_id,
        sufixo: l.sufixo,
        motivo: l.motivo,
        antes: intervalo(l.de_antes, l.ate_antes),
        depois: intervalo(l.de_depois, l.ate_depois),
        por: l.por,
        em: l.em,
      }))
      .sort((a, b) => a.numero - b.numero),
  };
}

/** Nome de cada usuário que a sessão lê. Sem linha: "Usuário removido"; leitura que falha: "Nome indisponível". */
export async function lerNomes(supabase: Cliente, ids: readonly (string | null)[]): Promise<(id: string | null) => string> {
  const unicos = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  const nomes = new Map<string, string>();
  let semNome = SEM_USUARIO;
  for (let i = 0; i < unicos.length; i += LOTE_IN) {
    const { data, error } = await supabase.from("app_user").select("id, nome").in("id", unicos.slice(i, i + LOTE_IN));
    if (error) {
      logger.warn({ err: error }, "[testemunho.lerNomes]");
      semNome = NOME_INDISPONIVEL;
    }
    for (const u of (data ?? []) as { id: string; nome: string | null }[]) if (u.nome) nomes.set(u.id, u.nome);
  }
  return (id) => (id ? (nomes.get(id) ?? semNome) : SEM_USUARIO);
}
