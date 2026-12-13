"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
import { ErrorState } from "@/components/ui/ErrorState";

/**
 * Root error boundary (App Router) — DS §6.3 "Erro" via `ErrorState` (T-87b).
 * Achado do `/repo-scan` (sessão 2026-08-26 (3)): nenhum `error.tsx` existia
 * no app — qualquer exceção não tratada em Server/Client Component quebrava
 * sem UI de recuperação. Este boundary cobre qualquer rota que não tenha o
 * seu próprio `error.tsx` mais específico.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-6">
      <ErrorState
        titulo="Algo deu errado"
        descricao="Um erro inesperado interrompeu esta tela. Tente novamente — se persistir, o time técnico já foi notificado."
        onRetry={reset}
      />
    </div>
  );
}
