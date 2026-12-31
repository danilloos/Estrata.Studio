/**
 * Envelope de resposta do envio offline: códigos de erro e formato de sucesso/falha.
 * Módulo PURO (sem I/O, sem dependência), usado pelo site (`/api/sync`) e pelo aplicativo de campo (`movel/`).
 * `lib/offline/protocol.ts` reexporta estes nomes; quem já importava de lá não muda.
 */

export type SyncErrorCode =
  | "validation"
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "stale"
  | "transition_invalid"
  // T-214 B-01: op de outra obra/usuário (ex.: outra aba trocou a obra).
  // NÃO permanente: a op fica pendente até a pessoa voltar ao contexto dela.
  | "origem_divergente"
  // T-250 6c: descarga esperando a carga chegar ao servidor (caso normal, até 24 h). NÃO permanente e NÃO
  // para o drain: só esta op espera a próxima tentativa.
  | "aguardando"
  | "server_error";

export interface SyncOkResponse {
  ok: true;
  /** creates: false quando o replay detectou operação já aplicada. */
  inserted?: boolean;
  /** updates: false NUNCA ocorre em ok:true (conflitos viram ok:false). */
  applied?: boolean;
  replay?: boolean;
  ensaioCampoId?: string;
  aplicacaoId?: string;
  pontoColetaId?: string;
  /** Aplicativo de campo: id do registro; `codigo` traz o definitivo e `avisos` o que a pessoa precisa saber. */
  sondagemId?: string;
  /** Aplicativo de campo: id da ficha de ensaio. */
  fichaId?: string;
  avisos?: string[];
  /** saida_create: id, código guardado e motivos da pendência de conferência (vazio = sem pendência). */
  saidaId?: string;
  codigo?: string;
  conferencia?: string[];
  previousStatus?: string;
  currentStatus?: string;
  valorAcumulado?: number | null;
  /**
   * T-61.1 (LWW hardening): relógio do server na resposta — o client
   * persiste o offset e usa hora corrigida no enqueue (ver clock.ts).
   */
  serverNow?: string;
}

export interface SyncErrorResponse {
  ok: false;
  code: SyncErrorCode;
  error: string;
  fieldErrors?: Record<string, string>;
  currentStatus?: string;
  /** T-61.1: âncora de relógio também em erros (drain captura sempre). */
  serverNow?: string;
}

/** Classificação client-side: erro permanente remove da fila? Não — marca. */
export function isPermanentErrorCode(code: SyncErrorCode): boolean {
  return (
    code === "validation" ||
    code === "bad_request" ||
    code === "forbidden" ||
    code === "not_found" ||
    code === "stale" ||
    code === "transition_invalid"
  );
}
