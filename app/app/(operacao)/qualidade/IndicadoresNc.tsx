import { KpiCard } from "@/components/ui/KpiCard";
import { formatDecimalAte } from "@/lib/domain/format";
import type { NcIndicadores } from "@/lib/qualidade/queries";
import { CATEGORIA_CANCELAMENTO_NC_LABEL, isCategoriaCancelamentoNc } from "@/lib/tarefa/nc/status";

/** Porcentagem com até uma casa; sem base de comparação é traço, nunca 0%. */
const parte = (n: number, total: number) => (total > 0 ? `${formatDecimalAte((n / total) * 100, 1)}%` : "—");
const canceladas = (n: number) => `${n} ${n === 1 ? "cancelada" : "canceladas"}`;

/**
 * Seis indicadores do cancelamento e da reabertura de NC (0243). Sem juízo de bom ou ruim: cancelar pode ser correção de
 * erro. Canceladas, categorias e tempo são do mês; voltas e contestações contam desde o início da obra, porque a volta
 * pode acontecer meses depois do encerramento.
 */
export function IndicadoresNc({ data, mes }: { data: NcIndicadores | null; mes: string }) {
  return (
    <section className="p-6 max-w-[1400px] mx-auto space-y-4" data-testid="nc-indicadores" aria-labelledby="nc-indicadores-titulo">
      <div>
        <h2 id="nc-indicadores-titulo" className="font-sans font-bold text-forest-ink text-app-body">
          Cancelamento e reabertura de não conformidades
        </h2>
        <p className="mt-1 max-w-[75ch] text-app-label text-lichen">
          Canceladas, categorias e tempo são de {mes}. As que voltaram e as contestações contam desde o início da obra.
        </p>
      </div>
      {data === null ? (
        <p className="text-app-body text-lichen" role="status">
          Não foi possível ler os indicadores agora. Recarregue a página.
        </p>
      ) : (
        <Grade data={data} />
      )}
    </section>
  );
}

function Grade({ data }: { data: NcIndicadores }) {
  const categorias = Object.entries(data.categorias).sort((a, b) => b[1] - a[1]);
  const esperando = data.contestacoes_esperando > 0 ? `${data.contestacoes_esperando} esperando resposta` : "";
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <KpiCard
        label="Canceladas no mês"
        value={parte(data.canceladas_mes, data.abertas_mes)}
        unidade={
          data.abertas_mes === 0
            ? `${data.canceladas_mes === 0 ? "nenhuma cancelada" : canceladas(data.canceladas_mes)}, nenhuma aberta`
            : `${canceladas(data.canceladas_mes)} para ${data.abertas_mes} ${data.abertas_mes === 1 ? "aberta" : "abertas"}`
        }
      />
      <div className="bg-paper rounded-card elev-lattice p-[18px]" data-testid="nc-indicadores-categorias">
        <h3 className="text-app-label text-lichen">Canceladas por categoria</h3>
        {categorias.length === 0 ? (
          <p className="mt-2 text-app-body text-lichen">Nenhuma cancelada no mês.</p>
        ) : (
          <dl className="mt-1">
            {categorias.map(([categoria, n]) => (
              <div key={categoria} className="flex items-baseline justify-between gap-3 text-app-body text-forest-ink">
                <dt>{isCategoriaCancelamentoNc(categoria) ? CATEGORIA_CANCELAMENTO_NC_LABEL[categoria] : "Sem categoria"}</dt>
                <dd className="font-semibold tnum">{n}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <KpiCard
        label="Tempo até cancelar"
        value={data.dias_ate_cancelar === null ? "—" : formatDecimalAte(data.dias_ate_cancelar, 1)}
        unidade={data.dias_ate_cancelar === null ? "nenhuma cancelada no mês" : "dias, em média"}
      />
      <KpiCard
        label="Encerradas que voltaram"
        value={parte(data.encerradas_voltaram, data.encerradas)}
        unidade={data.encerradas === 0 ? "nenhuma encerrada" : `${data.encerradas_voltaram} de ${data.encerradas}`}
      />
      <KpiCard
        label="Canceladas que voltaram"
        value={parte(data.canceladas_voltaram, data.canceladas)}
        unidade={data.canceladas === 0 ? "nenhuma cancelada" : `${data.canceladas_voltaram} de ${data.canceladas}`}
      />
      <KpiCard
        label="Contestações respondidas no prazo"
        value={parte(data.contestacoes_no_prazo, data.contestacoes)}
        unidade={
          data.contestacoes === 0
            ? esperando || "nenhuma contestação"
            : [`${data.contestacoes_no_prazo} de ${data.contestacoes}`, esperando].filter(Boolean).join(", ")
        }
      />
    </div>
  );
}
