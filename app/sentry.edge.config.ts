/**
 * Sentry — runtime Edge (middleware). Carregado pelo `instrumentation.ts`
 * quando `process.env.NEXT_RUNTIME === "edge"`. T-59(a).
 */
import { initSentry } from "./lib/sentry";

initSentry();
