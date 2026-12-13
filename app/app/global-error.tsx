"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

/**
 * global-error (T-62) — boundary do ROOT layout (App Router).
 *
 * Só renderiza quando o próprio layout/página falha a montar (erros de
 * renderização não capturados por `error.tsx` de rota). Deve embutir
 * `<html>`/`<body>` próprios — substitui o RootLayout inteiro.
 *
 * Reporta ao Sentry no `useEffect` (o init client já rodou via
 * `instrumentation-client.ts` importado no layout; sem DSN é no-op).
 * React 18: sem `useActionState` — handler simples de evento (molde do
 * plano, ver Handoff §armadilhas).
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
    <html lang="pt-BR">
      <body className="bg-parchment">
        <main className="min-h-screen flex items-center justify-center p-6">
          <section className="rounded-lg border border-subtle bg-white p-6 elev-lattice max-w-md w-full">
            <div className="flex flex-col items-center text-center py-8">
              <span className="text-[40px] mb-4" aria-hidden>
                ⚠️
              </span>
              <h1 className="text-[18px] font-bold text-forest-ink mb-2">
                Erro inesperado
              </h1>
              <p className="text-body-sm text-lichen mb-2">
                A tela falhou ao carregar. O erro já foi reportado
                automaticamente{" "}
                {error.digest ? (
                  <>
                    — referência{" "}
                    <code className="text-accent-700">{error.digest}</code>
                  </>
                ) : (
                  "à equipe técnica"
                )}
                .
              </p>
              <div className="flex gap-3 mt-4">
                <button
                  onClick={reset}
                  className="py-2.5 px-5 rounded-[7px] bg-forest-ink text-white text-[14px] font-bold hover:bg-forest-ink transition-colors"
                >
                  Tentar novamente
                </button>
                <button
                  onClick={() => window.location.assign("/home")}
                  className="py-2.5 px-5 rounded-[7px] border border-subtle text-[14px] font-bold text-forest-ink hover:bg-parchment transition-colors"
                >
                  Ir para a Home
                </button>
              </div>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
