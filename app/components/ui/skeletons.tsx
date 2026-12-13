import { Skeleton, SkeletonTableRows } from "./Skeleton";

/**
 * Skeletons por arquétipo (§6.3 do DS Brief — "skeleton por arquétipo:
 * listagem, detalhe, dashboard, grade, mapa... não spinner genérico").
 * Cada um espelha a forma real da tela que substitui — só o formato, sem
 * dado. `Skeleton`/`SkeletonTableRows` (T-87a) seguem sendo o primitivo;
 * estes compõem o layout por tipo de tela.
 */

export function SkeletonListagem() {
  return (
    <>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-7 w-64" />
      <div className="bg-paper border border-subtle rounded-lg p-4">
        <SkeletonTableRows linhas={5} colunas={4} />
      </div>
    </>
  );
}

export function SkeletonDetalhe() {
  return (
    <>
      <Skeleton className="h-4 w-32" />
      <div className="flex items-center gap-3">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-6 w-20 rounded-full" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="bg-paper border border-subtle rounded-lg p-5 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-2.5 w-24" />
              <Skeleton className="h-3.5 w-40" />
            </div>
          ))}
        </div>
        <div className="bg-paper border border-subtle rounded-lg p-5 space-y-3">
          <Skeleton className="h-3.5 w-36" />
          <SkeletonTableRows linhas={3} colunas={2} />
        </div>
      </div>
    </>
  );
}

export function SkeletonDashboard() {
  return (
    <>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-7 w-56" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-paper border border-subtle rounded-lg p-4 space-y-2">
            <Skeleton className="h-2.5 w-20" />
            <Skeleton className="h-6 w-16" />
          </div>
        ))}
      </div>
      <div className="bg-paper border border-subtle rounded-lg p-5">
        <Skeleton className="h-48 w-full" />
      </div>
    </>
  );
}

export function SkeletonGrade() {
  return (
    <>
      <Skeleton className="h-4 w-32" />
      <div className="flex items-center justify-between">
        <Skeleton className="h-7 w-48" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-24 rounded-full" />
          <Skeleton className="h-8 w-24 rounded-full" />
        </div>
      </div>
      <div className="bg-paper border border-data rounded-lg overflow-hidden">
        <SkeletonTableRows linhas={8} colunas={6} />
      </div>
    </>
  );
}

export function SkeletonMapa() {
  return (
    <>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-7 w-56" />
      <div className="flex gap-2">
        <Skeleton className="h-8 w-28 rounded-full" />
        <Skeleton className="h-8 w-28 rounded-full" />
        <Skeleton className="h-8 w-28 rounded-full" />
      </div>
      <Skeleton className="h-[420px] w-full rounded-card" />
    </>
  );
}
