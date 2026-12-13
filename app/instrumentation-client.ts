/**
 * Sentry — browser (renomeado de `sentry.client.config.ts` em T-62 para
 * seguir a convenção do SDK v10 e eliminar o DEPRECATION WARNING de build).
 *
 * No Next 14.2 este arquivo NÃO é auto-carregado — segue importado no
 * `app/layout.tsx` como efeito colateral do bundle client. Ao subir para
 * Next 15 o import manual pode ser removido (auto-detecção nativa).
 * T-59(a) · T-62.
 */
import * as Sentry from "@sentry/nextjs";
import { initSentry } from "./lib/sentry";

initSentry();

// SDK v10 exige este export quando o arquivo se chama instrumentation-client.*
// (aviso "ACTION REQUIRED" do build). Com tracesSampleRate: 0 é efetivamente
// no-op — fica pronto para quando o tracing for ligado.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
