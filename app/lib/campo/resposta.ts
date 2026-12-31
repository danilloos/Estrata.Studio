import type { SyncErrorCode, SyncErrorResponse, SyncOkResponse } from "@/lib/offline/envelope";

/** Resposta das gravações do aplicativo de campo. Recusa definitiva e falha passageira nunca se confundem. */
export type RespostaCampo = { status: number; corpo: SyncOkResponse | SyncErrorResponse };

const STATUS = { validation: 400, forbidden: 403, stale: 409, aguardando: 409, server_error: 503 } as const;
export const recusa = (code: keyof typeof STATUS & SyncErrorCode, error: string): RespostaCampo => ({
  status: STATUS[code],
  corpo: { ok: false, code, error },
});
export const aceito = (corpo: Omit<SyncOkResponse, "ok">): RespostaCampo => ({ status: 200, corpo: { ok: true, ...corpo } });

export const FALHOU = "O servidor não conseguiu gravar agora. O registro continua no aparelho.";
