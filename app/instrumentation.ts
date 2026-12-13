import * as Sentry from "@sentry/nextjs";
import { capture } from "@faundr/errors";

/**
 * Next instrumentation hook — bootstrap por runtime (T-59a).
 * Estável no Next 15; no 14.2 requer `experimental.instrumentationHook: true`
 * (ver next.config.mjs).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
    // Faundr: erros do servidor no painel, só no deploy de produção e com
    // FAUNDR_ERRORS=1 e FAUNDR_DSN definido (LGPD: desligado até o Faundr entrar
    // no inventário de operadores). Versão = RENDER_GIT_COMMIT.
    const { emDeployProducao } = await import("./lib/deploy-env");
    const { faundrDsn, faundrLigado } = await import("./lib/faundr");
    const dsn = faundrDsn(process.env);
    if (dsn && faundrLigado(process.env, emDeployProducao())) {
      const { init } = await import("@faundr/errors");
      init({ dsn, enabled: true });
    }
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
  // Faundr só recebe método e caminho; sem init (fora de produção) é no-op.
  void capture(error, { request: { method: request.method, url: request.path } });
  return Sentry.captureRequestError(error, request, context);
};
