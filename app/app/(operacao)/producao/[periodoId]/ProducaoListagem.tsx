"use client";

import { useMemo, useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TipBasic } from "@/components/ui/TipBasic";
import {
  ETAPA_SERVICO_FILTER_OPTIONS,
  type EtapaServicoFilterValue,
  type ProducaoEtapaRow,
} from "@/lib/trecho/producao/schema";
import {
  ETAPA_SERVICO_LABEL,
  PRODUCAO_UNIDADE_LABEL,
} from "@/lib/trecho/schema";
import {
  formatData,
  formatKmRange,
  formatMoeda,
  formatQuantidade,
} from "@/lib/trecho/format";
import type { PeriodoMedicaoStatus } from "@/lib/trecho/status";
import { InformarValorProducao } from "./InformarValorProducao";
import {
  TRECHO_SENTIDO_LABEL,
  TRECHO_PISTA_LABEL,
  rotuloFaixa,
} from "@/lib/trecho/status";

/**
 * ProducaoListagem (T-29 step 2 listagem)
 *
 * DataTable agrupado por etapa_servico (filtro via SegmentedControl).
 * Colunas:
 *   Data | Rodovia | KM | Local | Etapa | Qtd | Empreiteira | Valor unit. | Valor total
 *
 * - Filtro client-side por etapa_servico (SegmentedControl com 9 opções: todas + 8).
 * - Qtd é formatada + unidade (m³, m², t, ml).
 * - Valor total = quantidade × valor_unitario (quando ambos presentes).
 *
 * Pattern: lotes/LoteListagem.tsx (T-15) — DataTable + SegmentedControl filter.
 */
export interface ProducaoListagemProps {
  rows: ProducaoEtapaRow[];
  /** `podeVerValor` (lib/auth.ts), calculado na página. Sem ele, as colunas de valor não existem. */
  podeVerValor?: boolean;
  /** Status do período. "Informar valor" só aparece com `aberto` (o banco só grava valor em período aberto). */
  periodoStatus?: PeriodoMedicaoStatus;
}

export function ProducaoListagem({ rows, podeVerValor = false, periodoStatus }: ProducaoListagemProps) {
  const [filtroEtapa, setFiltroEtapa] = useState<EtapaServicoFilterValue>(
    "todos"
  );

  const filtered = useMemo(() => {
    if (filtroEtapa === "todos") return rows;
    return rows.filter((r) => r.etapa_servico === filtroEtapa);
  }, [rows, filtroEtapa]);

  const columns: DataTableColumn<ProducaoEtapaRow>[] = useMemo(
    () => [
      {
        key: "criado_em",
        header: "Data",
        accessor: (r) => formatData(r.criado_em),
        width: "110px",
      },
      {
        key: "rodovia",
        header: "Rodovia",
        accessor: (r) => r.rodovia,
        width: "100px",
      },
      {
        key: "km",
        header: "KM",
        accessor: (r) => formatKmRange(r.km_inicial, r.km_final),
      },
      {
        key: "local",
        header: "Local",
        accessor: (r) =>
          `${TRECHO_SENTIDO_LABEL[r.sentido]} · ${TRECHO_PISTA_LABEL[r.pista]} · ${
            rotuloFaixa(r.faixa)
          }`,
      },
      {
        key: "etapa_servico",
        header: "Etapa",
        accessor: (r) =>
          r.etapa_servico === "outro" && r.etapa_outro_descricao
            ? r.etapa_outro_descricao
            : ETAPA_SERVICO_LABEL[r.etapa_servico],
        width: "180px",
      },
      {
        key: "quantidade",
        header: (
          <span className="inline-flex items-center gap-1">
            <TipBasic
              label="Qtd"
              text="Quantidade executada nesta etapa. Unidade varia (m³/m²/t/ml) — vê coluna integrada."
            />
          </span>
        ),
        accessor: (r) =>
          formatQuantidade(r.quantidade, PRODUCAO_UNIDADE_LABEL[r.unidade]),
        align: "right",
        width: "120px",
      },
      {
        key: "empreiteira_nome",
        header: "Empreiteira",
        accessor: (r) => r.empreiteira_nome,
        width: "150px",
      },
      // Valor em reais (migration 0271): só admin e gestor. Para os demais a coluna não existe (nem vazia).
      ...(podeVerValor
        ? [
            {
              key: "valor_unitario",
              header: "Valor unit.",
              accessor: (r: ProducaoEtapaRow) => formatMoeda(r.valor_unitario),
              align: "right" as const,
              width: "130px",
            },
            {
              key: "valor_total",
              header: "Valor total",
              accessor: (r: ProducaoEtapaRow) =>
                r.valor_unitario !== null
                  ? formatMoeda(r.quantidade * r.valor_unitario)
                  : "—",
              align: "right" as const,
              width: "140px",
            },
          ]
        : []),
      // "Informar valor": mesma função que decide a coluna de valor (`podeVerValor`), e só com o período aberto.
      ...(podeVerValor && periodoStatus === "aberto"
        ? [
            {
              key: "acoes",
              header: "Ações",
              accessor: (r: ProducaoEtapaRow) => (
                <InformarValorProducao producaoId={r.id} periodoId={r.periodo_medicao_id} valorAtual={r.valor_unitario} />
              ),
              align: "right" as const,
              width: "190px",
            },
          ]
        : []),
    ],
    [podeVerValor, periodoStatus]
  );

  return (
    <div className="space-y-3" data-testid="producao-listagem">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-sans font-bold text-forest-ink text-base">
          Produções{" "}
          <span className="text-lichen font-semibold text-app-body ml-1">
            ({filtered.length} {filtered.length === 1 ? "registro" : "registros"})
          </span>
        </h2>
        <SegmentedControl
          options={ETAPA_SERVICO_FILTER_OPTIONS.map((o) => ({
            value: o.value,
            label: o.label,
          }))}
          value={filtroEtapa}
          onChange={(v) => setFiltroEtapa(v as EtapaServicoFilterValue)}
          ariaLabel="Filtrar por etapa de serviço"
        />
      </div>

      <DataTable
        columns={columns}
        rows={filtered}
        rowKey={(r) => r.id}
        emptyMessage={
          filtroEtapa === "todos"
            ? "Nenhuma produção lançada neste período. Use o formulário acima."
            : `Nenhuma produção para "${labelFor(filtroEtapa)}".`
        }
      />
    </div>
  );
}

function labelFor(v: EtapaServicoFilterValue): string {
  return (
    ETAPA_SERVICO_FILTER_OPTIONS.find((o) => o.value === v)?.label ?? v
  );
}
