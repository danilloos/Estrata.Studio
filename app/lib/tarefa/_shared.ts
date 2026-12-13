import "server-only";
import { mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";

/**
 * Compartilhado entre o núcleo de tarefa e seus sub-domínios
 * (`nc/` · `subtarefa/` · `comentario/` · `card_lote/`) — T-53 fatia 2.
 *
 * Só entra aqui o que tem consumidor em mais de um deles. `syncAtribuicoes` e
 * `enviarEmailsAtribuicao` NÃO estão aqui de propósito: só o núcleo os chama.
 */

export function translatePgError(
  err: ErroBancoEntrada | null | undefined,
  fallback = ""
): string {
  // Sem classe conhecida, devolve o texto do banco (ou o fallback do chamador).
  return mensagemErroBanco(err, {
    rls: "Acesso negado (RLS): você não tem permissão para esta tarefa.",
    duplicado: "Registro duplicado — a tarefa já existe para esta origem.",
    padrao: err?.message ?? fallback,
  });
}


export type TarefaWriteResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };
