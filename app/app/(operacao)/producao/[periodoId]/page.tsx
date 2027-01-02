import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { getActiveObraContext, podeReabrirPeriodo, podeVerValor } from "@/lib/auth";
import { getPeriodoMedicao, listAplicacoesAbertasDoPeriodo } from "@/lib/trecho/periodo/queries";
import { listProducaoByPeriodo } from "@/lib/trecho/producao/queries";
import { listEmpreiteirasForProducaoSelect } from "@/lib/empreiteira/queries";
import { PERIODO_MEDICAO_STATUS_LABEL } from "@/lib/trecho/status";
import {
  formatData,
  formatMesReferencia,
  formatMoeda,
} from "@/lib/trecho/format";
import { ProducaoFormPanel } from "./ProducaoFormPanel";
import { ProducaoListagem } from "./ProducaoListagem";
import { PeriodoStatusActions } from "./PeriodoStatusActions";
import { AplicacoesAbertasDoPeriodo } from "./AplicacoesAbertasDoPeriodo";

/**
 * T-29 — Detalhe do período de medição (step 2).
 *
 * Server Component:
 *   - resolve obra ativa
 *   - busca período (404 se não existe ou não acessível via RLS)
 *   - busca produções do período + KPIs
 *   - busca empreiteiras para o select do form
 *   - renderiza header + KPIs + ProducaoFormPanel + ProducaoListagem
 *
 * Pattern: lotes/[id]/page.tsx (T-16) — server busca dados,客户端 components
 * lidam com form/lista.
 *
 * Gate de status: se periodo.status !== 'aberto', o form desabilita submit
 * e mostra banner (ProducaoFormPanel). A action também re-checa antes do
 * insert (defense in depth).
 */
export default async function PeriodoDetalhePage(
  props: {
    params: Promise<{ periodoId: string }>;
  }
) {
  const params = await props.params;
  const { obraId } = await getActiveObraContext();
  // Valor em reais (migration 0271): só admin e gestor. Decide o que as consultas leem e o que a tela mostra.
  const verValor = await podeVerValor(obraId);
  const periodo = await getPeriodoMedicao(params.periodoId, obraId, verValor);
  if (!periodo) notFound();

  const isAberto = periodo.status === "aberto";

  const [{ rows, kpis }, empreiteiras, podeReabrir, aplicacoesAbertas] = await Promise.all([
    listProducaoByPeriodo(periodo.id, obraId, verValor),
    listEmpreiteirasForProducaoSelect(obraId),
    podeReabrirPeriodo(obraId),
    // T-272 F8: só importa ao sair de `aberto`; nos outros status a lista fica vazia sem consultar.
    isAberto ? listAplicacoesAbertasDoPeriodo(periodo.id, obraId) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      {/* Breadcrumb + título */}
      <div className="space-y-2">
        <BackLink href="/producao" label="Voltar para períodos" />
        {/* T-165 f2: gatilho do cadastro no canto superior direito. */}
        <header className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-app-h1 text-forest-ink">
              Produção — {formatMesReferencia(periodo.mes_referencia)} · Nº{" "}
              {periodo.numero}
            </h1>
            <p className="text-app-body text-lichen mt-0.5">
              {periodo.empreiteira_nome} ·{" "}
              {PERIODO_MEDICAO_STATUS_LABEL[periodo.status]} · aberto em{" "}
              {formatData(periodo.aberto_em)}
            </p>
          </div>
          {/* O banco recusa produção em período não-aberto (0154): sem gatilho, nada abre sobre os botões de status. */}
          {isAberto && (
            <ProducaoFormPanel
              periodo={periodo}
              empreiteiras={empreiteiras}
              disabled={false}
              podeVerValor={verValor}
            />
          )}
        </header>
      </div>

      {/* KPIs por unidade */}
      <div
        className={`grid grid-cols-2 gap-3 ${verValor ? "md:grid-cols-5" : "md:grid-cols-4"}`}
        data-testid="periodo-kpis"
      >
        <KpiTile label="Total de etapas" value={String(kpis.total_etapas)} />
        <KpiTile
          label="Volume (m³)"
          value={fmt(kpis.quantidade_total.m3)}
        />
        <KpiTile label="Área (m²)" value={fmt(kpis.quantidade_total.m2)} />
        <KpiTile label="Massa (t)" value={fmt(kpis.quantidade_total.t)} />
        {verValor && (
          <KpiTile
            label="Valor total"
            value={formatMoeda(kpis.valor_total)}
          />
        )}
      </div>

      {/* Banner quando período não-aberto — leitura somente */}
      {!isAberto && (
        <div
          role="alert"
          className="bg-status-warn-bg text-status-warn-text text-app-body rounded-md px-3 py-2"
          data-testid="periodo-somente-leitura"
        >
          Período {PERIODO_MEDICAO_STATUS_LABEL[periodo.status].toLowerCase()} —
          apenas períodos abertos aceitam lançamentos de produção. Edição
          desabilitada.
        </div>
      )}

      {/* T-29.B — Transições de status do período */}
      <PeriodoStatusActions
        periodo={periodo}
        podeReabrir={podeReabrir}
        aplicacoesAbertas={aplicacoesAbertas.length}
        podeVerValor={verValor}
        lancamentosSemValor={verValor ? rows.filter((r) => r.valor_unitario === null).length : 0}
      />
      <AplicacoesAbertasDoPeriodo aplicacoes={aplicacoesAbertas} />

      {/* Form de nova produção (desabilita se período não-aberto) */}

      {/* Listagem agrupada por etapa */}
      <ProducaoListagem rows={rows} podeVerValor={verValor} periodoStatus={periodo.status} />
    </div>
  );
}

// ---- sub-componentes locais ----

function KpiTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-paper border border-subtle rounded-md px-3 py-2">
      <div className="text-label-sm font-semibold text-lichen">
        {label}
      </div>
      <div className="text-h3 font-bold text-forest-ink mt-0.5">{value}</div>
    </div>
  );
}

function fmt(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "0";
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}
