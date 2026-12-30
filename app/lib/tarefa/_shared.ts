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


/** NC terminada (encerrada ou cancelada) que veio antes da NC criada agora. */
export type NcAnterior = { id: string; numero: string | null; etapa: "encerrada" | "cancelada" };

export type TarefaWriteResult =
  | {
      ok: true;
      id: string;
      /** Só NC: já havia uma NC aberta da origem; nada novo nasceu. */
      reaproveitada?: boolean;
      /** Só NC: a anterior foi cancelada e a medida não mudou; nada nasceu. `id` é a cancelada. */
      ignorada?: boolean;
      /** Só NC: a NC nova nasceu depois desta. */
      anterior?: NcAnterior;
    }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };
