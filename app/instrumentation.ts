import * as Sentry from "@sentry/nextjs";

/**
 * Next instrumentation hook — bootstrap por runtime (T-59a).
 * Estável no Next 15; no 14.2 requer `experimental.instrumentationHook: true`
 * (ver next.config.mjs).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // O Node desiste de cada endereço do banco em 250 ms. Com o servidor longe do banco (cerca de 200 ms de ida e volta),
    // uma oscilação pequena reprovava `/api/health` e a hospedagem tirava o site do ar. Antes de qualquer conexão.
    const net = await import("node:net");
    net.setDefaultAutoSelectFamilyAttemptTimeout(2000);
    await import("./sentry.server.config");
    // T-260 (DECISÃO-94): apaga do armazenamento as fotos originais sem estampa que estão na fila do banco
    // (migration 0144). Em segundo plano, sem segurar o arranque; fora do build e só com banco e R2 configurados.
    const { deveRodarPurga, purgarFotosOriginaisNoArranque } = await import("./lib/lgpd/purga_fotos");
    if (deveRodarPurga(process.env)) void purgarFotosOriginaisNoArranque();
    // Limpeza diária dos registros vencidos da proteção de acesso (migration 0192): dispara agora e a cada hora; o banco
    // garante no máximo uma limpeza a cada 23 h no total. Nunca derruba o arranque.
    try {
      const { deveRodarLimpeza, iniciarLimpezaDiaria } = await import("./lib/neon/limpeza-protecao");
      if (deveRodarLimpeza(process.env)) iniciarLimpezaDiaria();
    } catch {
      // sem a limpeza o servidor sobe do mesmo jeito; a próxima subida tenta de novo
    }
    // Prazo de guarda das cargas de cada cliente (migration 0256): agora e a cada hora; o banco faz uma volta por dia.
    try {
      const { deveRodarLimpeza } = await import("./lib/neon/limpeza-protecao");
      const { iniciarGuardaCarga } = await import("./lib/lgpd/guarda_carga_rotina");
      if (deveRodarLimpeza(process.env)) iniciarGuardaCarga();
    } catch {
      // o servidor sobe do mesmo jeito; `/api/rotinas` passa a responder "parada"
    }
    // Aviso por e-mail no dia do prazo da NC (migration 0238): agora e a cada hora. O alarme é `/api/rotinas`.
    try {
      const { deveRodarAvisoPrazo, iniciarAvisoPrazo } = await import("./lib/tarefa/nc/aviso_prazo");
      if (deveRodarAvisoPrazo(process.env)) iniciarAvisoPrazo();
    } catch {
      // o servidor sobe do mesmo jeito; `/api/rotinas` passa a responder "parada"
    }
    // Resumo semanal de NC para quem só acompanha (migration 0243): mesma condição e mesmo alarme do aviso de prazo.
    try {
      const { deveRodarAvisoPrazo } = await import("./lib/tarefa/nc/aviso_prazo");
      const { iniciarResumoSemanal } = await import("./lib/tarefa/nc/resumo_semanal");
      if (deveRodarAvisoPrazo(process.env)) iniciarResumoSemanal();
    } catch {
      // idem
    }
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
