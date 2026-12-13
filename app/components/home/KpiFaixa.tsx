import { KpiCard } from "@/components/ui/KpiCard";
import { buildHomeKpiCards, type HomeKpiExtras, type HomeKpis } from "@/lib/home/schema";

/**
 * Faixa de indicadores da Home (T-153) — sucede o `KpiOverlay` da Fase 8.3.
 *
 * O overlay ficava `absolute` SOBRE o mapa: escondia justamente a área
 * central do mapa, colidia com a legenda de camadas (que renderizava atrás
 * dos cards) e limitava a 4 indicadores por falta de espaço. Agora a faixa
 * fica ACIMA do mapa, em cards compactos (`size="sm"`), e o mapa recupera a
 * largura inteira.
 */
export function KpiFaixa({ kpis, extras }: { kpis: HomeKpis; extras?: HomeKpiExtras }) {
  const cards = buildHomeKpiCards(kpis, extras);
  return (
    <div
      className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7"
      data-kpi-faixa
    >
      {cards.map((card) => (
        <KpiCard key={card.label} {...card} size="sm" />
      ))}
    </div>
  );
}
