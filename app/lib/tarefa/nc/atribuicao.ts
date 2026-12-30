import type { MembroObraOption } from "../schema";

/**
 * NC só vai para quem vê relatórios na obra (fiscal da usina e apontador não veem o quadro de NC; ver
 * `podeVerRelatorios` em lib/auth.ts e a migration 0176). Vale SÓ para NC: tarefa comum continua indo para o campo.
 * O campo `ve_relatorios` do membro vem de `listMembrosObra`, que usa a mesma regra de papéis (`papelVeRelatorios`).
 */
export const SEM_ACESSO_NC_RESPONSAVEL = "Esta pessoa não tem acesso a não conformidades. Escolha outra pessoa.";

/** Frase de recusa se algum dos `uids` é membro sem acesso a relatórios; senão null. */
export function atribuicaoNcRecusada(membros: readonly MembroObraOption[], uids: readonly string[]): string | null {
  const semAcesso = new Set(membros.filter((m) => m.ve_relatorios === false).map((m) => m.user_id));
  return uids.some((uid) => semAcesso.has(uid)) ? SEM_ACESSO_NC_RESPONSAVEL : null;
}
