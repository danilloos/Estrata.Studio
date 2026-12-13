import * as Sentry from "@sentry/nextjs";
import { redactEventoSentry } from "./redact";
import { emDeployProducao } from "./deploy-env";

/**
 * Sentry — inicialização compartilhada pelos 3 runtimes (nodejs/edge via
 * `instrumentation.ts`, browser via import no layout). T-59(a).
 *
 * - **Free tier** (5k eventos/mês): `tracesSampleRate: 0` — sem tracing de
 *   performance, só erros.
 * - **PII/credenciais**: `beforeSend` censura com a MESMA lista do logger
 *   e tira a query string das URLs (tokens de uso único)
 *   (`lib/redact.ts` — fonte única).
 * - **No-op sem DSN**: sem DSN (dev local, CI) não inicializa nada — evita
 *   warning de "No DSN provided" no boot.
 *
 * **DSN no client via runtime, não build-time** (Render): o `docker build`
 * do Render não recebe as env vars do serviço (ARG declarado no Dockerfile
 * não bastou — verificado empiricamente em 2026-08-15), então o bundle não
 * pode confiar no inlining de `NEXT_PUBLIC_*`. O layout server-side injeta
 * `window.__SENTRY_DSN__` em runtime (script inline); aqui lemos `window`
 * no browser e `process.env` no server.
 */

declare global {
  interface Window {
    __SENTRY_DSN__?: string;
  }
}

export function initSentry(): void {
  // Browser: só o DSN injetado em runtime pelo layout (que já o omite fora do
  // deploy de produção) — nunca o `NEXT_PUBLIC_*` inlinado no bundle de um
  // build local. Servidor: só no deploy de produção (`lib/deploy-env.ts`).
  const dsn =
    typeof window !== "undefined"
      ? window.__SENTRY_DSN__
      : emDeployProducao()
        ? process.env.NEXT_PUBLIC_SENTRY_DSN
        : undefined;
  if (!dsn) return;
  Sentry.init({
    dsn,
    tracesSampleRate: 0,
    environment: process.env.NODE_ENV,
    beforeSend: (event) => redactEventoSentry(event),
  });
}
