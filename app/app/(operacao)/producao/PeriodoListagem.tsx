"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PERIODO_MEDICAO_STATUS_LABEL } from "@/lib/trecho/status";
import {
  periodoToBadgeStatus,
  type PeriodoMedicaoListRow,
} from "@/lib/trecho/periodo/schema";
import {
  formatData,
  formatMesReferencia,
  formatMoeda,
} from "@/lib/trecho/format";

/**
 * PeriodoListagem (T-29 step 1)
 *
 * DataTable com colunas:
 *   Mês ref. | Empreiteira | Nº | Status | Valor acumulado | Qtd etapas
 *
 * - Linhas clicáveis navegam para `/producao/[id]`.
 * - Status (aberto/em_fechamento/fechado/cancelado) usa StatusBadge.
 * - Valor acumulado pode ser null (período recém-aberto) → "—".
 *
 * Pattern: lotes/LoteListagem.tsx (T-15) — DataTable com onRowClick.
 */
export interface PeriodoListagemProps {
  rows: PeriodoMedicaoListRow[];
  /** `podeVerValor` (lib/auth.ts), calculado na página. Sem ele, a coluna de valor acumulado não existe. */
  podeVerValor?: boolean;
}

export function PeriodoListagem({ rows, podeVerValor = false }: PeriodoListagemProps) {
  const router = useRouter();

  const columns: DataTableColumn<PeriodoMedicaoListRow>[] = useMemo(
    () => [
      {
        key: "mes_referencia",
        header: "Mês ref.",
        accessor: (r) => formatMesReferencia(r.mes_referencia),
        width: "110px",
      },
      {
        key: "empreiteira_nome",
        header: "Empreiteira",
        accessor: (r) => r.empreiteira_nome,
      },
      {
        key: "numero",
        header: "Nº",
        accessor: (r) => String(r.numero),
        align: "right",
        width: "70px",
      },
      {
        key: "status",
        header: "Status",
        width: "150px",
        render: (r) => (
          <StatusBadge
            status={periodoToBadgeStatus(r.status)}
            label={PERIODO_MEDICAO_STATUS_LABEL[r.status]}
          />
        ),
      },
      ...(podeVerValor
        ? [
            {
              key: "valor_acumulado",
              header: "Valor acumulado",
              accessor: (r: PeriodoMedicaoListRow) => formatMoeda(r.valor_acumulado),
              align: "right" as const,
              width: "170px",
            },
          ]
        : []),
      {
        key: "qtd_etapas",
        header: "Qtd etapas",
        accessor: (r) =>
          `${r.qtd_etapas} ${r.qtd_etapas === 1 ? "etapa" : "etapas"}`,
        align: "right",
        width: "130px",
      },
      {
        key: "aberto_em",
        header: "Aberto em",
        accessor: (r) => formatData(r.aberto_em),
        width: "120px",
      },
    ],
    [podeVerValor]
  );

  return (
    <div className="space-y-3" data-testid="periodo-listagem">
      <h2 className="font-sans font-bold text-forest-ink text-base">
        Períodos de medição{" "}
        <span className="text-lichen font-semibold text-app-body ml-1">
          ({rows.length} {rows.length === 1 ? "registro" : "registros"})
        </span>
      </h2>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/producao/${r.id}`)}
        emptyMessage="Nenhum período de medição cadastrado nesta obra."
      />
    </div>
  );
}
