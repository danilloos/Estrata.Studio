import clsx from "clsx";

/**
 * Skeleton (T-87a) — DS §10.3 "Skeleton · listagem".
 *
 * Pulso respeita `prefers-reduced-motion` de graça — a keyframe usa
 * `animate-pulse` do Tailwind, e a regra global em `globals.css` já
 * desliga toda animação/transição sob essa preferência.
 */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      data-skeleton
      className={clsx("animate-pulse rounded-sm bg-status-draft-bg", className)}
    />
  );
}

/** Linhas de skeleton no formato de uma listagem densa — largura varia por coluna. */
export function SkeletonTableRows({ linhas = 5, colunas = 4 }: { linhas?: number; colunas?: number }) {
  return (
    <div data-skeleton-table className="flex flex-col gap-2">
      {Array.from({ length: linhas }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3">
          {Array.from({ length: colunas }).map((__, j) => (
            <Skeleton key={j} className="h-3.5 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}
