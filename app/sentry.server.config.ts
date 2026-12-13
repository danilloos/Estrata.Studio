/**
 * Sentry — runtime Node.js (server components, Server Actions, Route
 * Handlers). Carregado pelo `instrumentation.ts` quando
 * `process.env.NEXT_RUNTIME === "nodejs"`. T-59(a).
 */
import { initSentry } from "./lib/sentry";

initSentry();
