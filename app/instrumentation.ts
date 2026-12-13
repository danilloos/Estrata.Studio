import * as Sentry from "@sentry/nextjs";

/**
 * Next instrumentation hook — bootstrap por runtime (T-59a).
 * Estável no Next 15; no 14.2 requer `experimental.instrumentationHook: true`
 * (ver next.config.mjs).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
    // T-260 (DECISÃO-94): apaga do armazenamento as fotos originais sem estampa que estão na fila do banco
    // (migration 0144). Em segundo plano, sem segurar o arranque; fora do build e só com banco e R2 configurados.
    const { deveRodarPurga, purgarFotosOriginaisNoArranque } = await import("./lib/lgpd/purga_fotos");
    if (deveRodarPurga(process.env)) void purgarFotosOriginaisNoArranque();
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

// T-188: o Sentry avisava no build que faltava este hook — sem ele, erros de
// Server Components aninhados e de Server Actions não chegam ao Sentry.
export const onRequestError: typeof Sentry.captureRequestError = (error, request, context) => {
  return Sentry.captureRequestError(error, request, context);
};
