import "server-only";
import pino from "pino";
import { REDACT_PATHS } from "./redact";

/**
 * Logger estruturado (T-52 — achado `/code-audit` 2026-08-11: só
 * `console.warn`/`console.error` esparsos, sem correlação entre chamadas da
 * mesma requisição, sem níveis, sem JSON parseável).
 *
 * Migração dos call sites concluída em T-59 (2026-08-14): 93 ocorrências em
 * 15 arquivos trocadas por `logger.warn/error` com `{ err }` serializado.
 * Decisão de escopo registrada no Handoff: **sem requestId** — threading
 * implícito via AsyncLocalStorage foi considerado over-engineering para o
 * volume atual (SEC-2 §2); `withRequestContext` permanece disponível para
 * quem quiser correlação manual.
 *
 * Uso:
 *   import { logger } from "@/lib/logger";
 *   logger.warn({ err }, "[lote.createLote] falha ao inserir");
 */

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
  base: { env: process.env.NODE_ENV },
  formatters: {
    level: (label) => ({ level: label }),
  },
});

/**
 * Logger filho com `requestId` (e opcionalmente `userId`) anexados a todo
 * log subsequente — correlaciona múltiplas linhas de log com a mesma
 * requisição/Server Action.
 */
export function withRequestContext(requestId: string, userId?: string) {
  return logger.child({ requestId, ...(userId ? { userId } : {}) });
}
