import { RouteProgressSignal } from "./RouteProgressSignal";
import {
  SkeletonDashboard,
  SkeletonDetalhe,
  SkeletonGrade,
  SkeletonListagem,
  SkeletonMapa,
} from "./skeletons";

export type PageLoadingArchetype = "listagem" | "detalhe" | "dashboard" | "grade" | "mapa";

/**
 * PageLoading — fallback de `loading.tsx` de rota (Task usuário 2026-08-22
 * #1 + Fase 1 do motion 2026-08-25: skeleton por arquétipo, §6.3 do DS
 * Brief, em vez de 1 formato genérico pra todas as 60 rotas).
 *
 * Também monta `RouteProgressSignal` — é o que liga a barra de progresso
 * do topo (e o loader de marca, quando a navegação troca de módulo) ao
 * ciclo de vida real do Suspense: nasce quando o fallback aparece, morre
 * quando o conteúdo real substitui.
 *
 * `archetype` default = "listagem" — comportamento idêntico ao anterior
 * pras rotas que ainda não migraram pro arquétipo específico.
 */
export function PageLoading({ archetype = "listagem" }: { archetype?: PageLoadingArchetype }) {
  return (
    <div
      className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5"
      data-testid="page-loading"
      data-archetype={archetype}
      role="status"
      aria-label="Carregando…"
    >
      <RouteProgressSignal />
      {archetype === "listagem" && <SkeletonListagem />}
      {archetype === "detalhe" && <SkeletonDetalhe />}
      {archetype === "dashboard" && <SkeletonDashboard />}
      {archetype === "grade" && <SkeletonGrade />}
      {archetype === "mapa" && <SkeletonMapa />}
    </div>
  );
}
