"use client";

import { SoEscrita } from "@/lib/hooks/usePodeEscrever";
import Link from "next/link";
import { KpiCardFicha } from "./KpiCardFicha";
import type { KpiDashboardData } from "@/lib/qualidade/queries";

/**
 * QualidadeDashboard (T-40.0) — painel de KPIs de qualidade da obra ativa.
 *
 * Layout:
 *   ┌─ Header ────────────────────────────────────────────────┐
 *   │ Qualidade da obra  ·  Referência: agosto/2026            │
 *   ├──────────────────────────────────────────────────────────┤
 *   │ 3 de 39 ensaios reprovados (7,7%). 12 fichas aguardam…   │ ← Resumo
 *   └──────────────────────────────────────────────────────────┘
 *   ┌─ Card 1 ──┐ ┌─ Card 2 ──┐ ┌─ Card 3 ──┐ ┌─ Card 4 ──┐
 *   │ Ensaios   │ │ Não conf. │ │ Fator de  │ │ Aguardando│
 *   │ no mês    │ │           │ │ pagamento │ │ conclusão │
 *   └───────────┘ └───────────┘ └───────────┘ └───────────┘
 *
 * **Revisão de comunicação (2026-08-20):** os 4 cards tinham o mesmo peso
 * visual e rótulo em jargão ("Taxa NC", "FP médio"), então nenhum respondia
 * a pergunta que o gestor faz ao abrir a tela. Entrou a frase-resumo acima
 * dos cards (ver `Resumo`) e os rótulos foram escritos por extenso.
 *
 * 4 cards (spec §7), agora como apoio ao resumo:
 *   1. Ensaios no mês — validados / total (drilldown: /fichas?status=validado).
 *   2. Não conformidade — % (drilldown: /fichas?status=reprovado).
 *   3. Fator de pagamento — média do mês (drilldown: /lotes).
 *   4. Aguardando conclusão — fichas abertas (drilldown: /fichas?status=rascunho).
 *
 * Empty state: sem nenhum ensaio nem pendência, mostra CTA para cadastrar a
 * primeira ficha (antes só citava o caminho "/fichas" como texto).
 */
export interface QualidadeDashboardProps {
  data: KpiDashboardData;
}

const MESES_PT_BR = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

export function QualidadeDashboard({ data }: QualidadeDashboardProps) {
  const isEmpty =
    data.cards.ensaiosNoMes.total === 0 && data.cards.pendencias.total === 0;

  return (
    <div
      className="p-6 max-w-[1400px] mx-auto space-y-5"
      data-testid="qualidade-dashboard"
    >
      <header
        className="flex items-end justify-between gap-4 flex-wrap"
        data-testid="qualidade-header"
      >
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">
            Qualidade da obra
          </h1>
          <p className="text-app-body text-lichen mt-1">
            Referência: {MESES_PT_BR[data.mes - 1]}/{data.ano}
          </p>
        </div>
      </header>

      {!isEmpty && <Resumo data={data} />}

      {isEmpty ? (
        <EmptyState />
      ) : (
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          data-testid="qualidade-cards-grid"
        >
          <KpiCardFicha
            cardId="ensaios-no-mes"
            label="Ensaios no mês"
            value={data.cards.ensaiosNoMes.valor}
            unidade={`validados de ${data.cards.ensaiosNoMes.total}`}
            drilldownHref="/fichas?status=validado"
          />

          <KpiCardFicha
            cardId="taxa-nc"
            label="Não conformidade"
            value={
              data.cards.taxaNc.percentual === null
                ? "—"
                : String(data.cards.taxaNc.percentual).replace(".", ",")
            }
            unidade={data.cards.taxaNc.percentual === null ? "" : "%"}
            drilldownHref="/fichas?status=reprovado"
          />

          <KpiCardFicha
            cardId="fp-medio"
            label="Fator de pagamento"
            value={
              data.cards.fpMedio.valor === null
                ? "—"
                : data.cards.fpMedio.valor
                    .toFixed(3)
                    .replace(".", ",")
            }
            unidade={data.cards.fpMedio.valor === null ? "" : "médio no mês"}
            // T-32: FP médio calculado sobre lote_usinagem.fp_calculado.
            drilldownHref="/lotes"
          />

          <KpiCardFicha
            cardId="pendencias"
            label="Aguardando conclusão"
            value={data.cards.pendencias.total}
            unidade={data.cards.pendencias.total === 1 ? "ficha" : "fichas"}
            drilldownHref="/fichas?status=rascunho"
          />
        </div>
      )}

      {/* Detalhamento por status (tabela auxiliar) */}
      {!isEmpty && <DetalhamentoPendencias data={data} />}
    </div>
  );
}

// ----------------------------------------------------------------------------

/**
 * Frase-resumo acima dos cards.
 *
 * Storytelling com dados: quatro números do mesmo tamanho não respondem a
 * pergunta que o gestor faz ao abrir a tela ("a obra está conforme?"). O
 * resumo responde em uma frase e os cards viram apoio.
 *
 * Só afirma o que o dado sustenta: contagem e percentual reais. **Não**
 * classifica como bom ou ruim — o limite aceitável é contratual e varia por
 * cliente (ver `plano_controle_tecnologico`, T-73). Dizer "taxa saudável"
 * aqui seria inventar um critério que o sistema ainda não conhece.
 */
function Resumo({ data }: { data: KpiDashboardData }) {
  const { taxaNc, pendencias } = data.cards;
  const avaliados = taxaNc.validados + taxaNc.reprovados;

  let conformidade: string;
  if (avaliados === 0) {
    conformidade = "Nenhum ensaio concluído neste mês ainda.";
  } else if (taxaNc.reprovados === 0) {
    conformidade = `Nenhuma não conformidade em ${avaliados} ${
      avaliados === 1 ? "ensaio concluído" : "ensaios concluídos"
    }.`;
  } else {
    const pct =
      taxaNc.percentual === null
        ? ""
        : ` (${String(taxaNc.percentual).replace(".", ",")}%)`;
    conformidade = `${taxaNc.reprovados} de ${avaliados} ${
      avaliados === 1 ? "ensaio reprovado" : "ensaios reprovados"
    }${pct}.`;
  }

  const pendentes =
    pendencias.total === 0
      ? null
      : `${pendencias.total} ${
          pendencias.total === 1 ? "ficha aguarda" : "fichas aguardam"
        } conclusão.`;

  return (
    <p
      className="font-sans text-forest-ink text-lg"
      data-testid="qualidade-resumo"
    >
      {conformidade}
      {pendentes && <span className="text-lichen"> {pendentes}</span>}
    </p>
  );
}

function EmptyState() {
  return (
    <div
      className="bg-paper border border-subtle rounded-lg p-8 text-center"
      data-testid="qualidade-empty-state"
    >
      <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
        Nenhum ensaio registrado nesta obra
      </div>
      <p className="text-app-body text-lichen">
        Os indicadores aparecem aqui assim que a primeira ficha for cadastrada.
      </p>
      <SoEscrita>
        <Link
          href="/fichas"
          className="inline-block mt-4 px-4 py-2 rounded-sm bg-accent-700 text-paper text-app-body font-semibold"
          data-testid="qualidade-empty-cta"
        >
          Cadastrar primeira ficha
        </Link>
      </SoEscrita>
    </div>
  );
}

function DetalhamentoPendencias({ data }: { data: KpiDashboardData }) {
  const { pendencias } = data.cards;
  if (pendencias.total === 0) return null;

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="qualidade-detalhamento"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-3">
        Pendências por status
      </h2>
      <dl className="grid grid-cols-3 gap-4">
        <div data-testid="qualidade-det-rascunho">
          <dt className="text-label-xs text-lichen">Rascunho</dt>
          <dd className="font-sans font-bold text-forest-ink text-lg">
            {pendencias.rascunho}
          </dd>
        </div>
        <div data-testid="qualidade-det-em-coleta">
          <dt className="text-label-xs text-lichen">Em coleta</dt>
          <dd className="font-sans font-bold text-forest-ink text-lg">
            {pendencias.emColeta}
          </dd>
        </div>
        <div data-testid="qualidade-det-em-ensaio">
          <dt className="text-label-xs text-lichen">Em ensaio</dt>
          <dd className="font-sans font-bold text-forest-ink text-lg">
            {pendencias.emEnsaio}
          </dd>
        </div>
      </dl>
    </section>
  );
}
