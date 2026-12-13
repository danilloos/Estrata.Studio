"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Pagination } from "@/components/ui/Pagination";
import { formatDate } from "@/lib/domain/format";
import { LISTAGEM_PAGE_SIZE } from "@/lib/domain/pagination";
import { usePatchSearchParams } from "@/lib/hooks/usePatchSearchParams";
import {
  ENSAIO_ETAPA_FILTER_OPTIONS,
  ENSAIO_ETAPA_LABEL,
  ENSAIO_PARECER_FILTER_OPTIONS,
  ENSAIO_REF_TIPO_LABEL,
  type EnsaioEtapaFilterValue,
  type EnsaioParecerFilterValue,
} from "@/lib/ensaio/status";
import { formatResultado, toBadgeStatus, type EnsaioListRow } from "@/lib/ensaio/schema";

/**
 * EnsaioListagem (T-23)
 *
 * DataTable com duplo filtro (SegmentedControl de etapa + parecer) e linhas
 * clicáveis. Click na linha navega para `/ensaios/[id]` (detalhe denso T-29+).
 *
 * Colunas (spec Tela 11 design handoff):
 *   Etapa | Referência | Tipo de ensaio | Resultado | Data | Parecer
 *
 * - Referência (ref_label): label humano preenchido no INSERT (ex.: "LT-2026-0147",
 *   "BR-116 km 423+500", "PD-008 · CBUQ IV"). Se vazio, mostra ref_tipo como
 *   fallback ("Lote de usinagem", "Rodovia / KM", etc.).
 * - Resultado: valor + unidade do jsonb resultado. Categóricos ("conforme")
 *   vêm como string; numéricos como number. Formatamos de forma unificada.
 * - Etapa exibe o rótulo pt-BR (ENSAIO_ETAPA_LABEL).
 *
 * T-64: filtros + paginação são query params (`?etapa=&parecer=&page=`) — a
 * página server já entrega só a página/filtros pedidos (`lib/ensaio/queries.ts`).
 */
export interface EnsaioListagemProps {
  rows: EnsaioListRow[];
  page: number;
  total: number;
  filtroEtapa: EnsaioEtapaFilterValue;
  filtroParecer: EnsaioParecerFilterValue;
}

export function EnsaioListagem({
  rows,
  page,
  total,
  filtroEtapa,
  filtroParecer,
}: EnsaioListagemProps) {
  const router = useRouter();
  const patchSearchParams = usePatchSearchParams();

  const columns: DataTableColumn<EnsaioListRow>[] = useMemo(
    () => [
      {
        key: "etapa",
        header: "Etapa",
        accessor: (r) => ENSAIO_ETAPA_LABEL[r.etapa],
        width: "120px",
      },
      {
        key: "ref_label",
        header: "Referência",
        accessor: (r) =>
          r.ref_label ?? ENSAIO_REF_TIPO_LABEL[r.ref_tipo],
      },
      {
        key: "tipo",
        header: "Tipo de ensaio",
        accessor: (r) => r.tipo,
      },
      {
        key: "resultado",
        header: "Resultado",
        accessor: (r) => formatResultado(r.resultado_valor, r.resultado_unidade),
        width: "120px",
      },
      {
        key: "data",
        header: "Data",
        accessor: (r) => formatDate(r.data),
        width: "120px",
      },
      {
        key: "parecer",
        header: "Parecer",
        width: "140px",
        render: (r) => <StatusBadge status={toBadgeStatus(r.parecer)} />,
      },
    ],
    []
  );

  const hasFilter =
    filtroEtapa !== "todos" || filtroParecer !== "todos";

  return (
    <div className="space-y-3" data-testid="ensaio-listagem">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-sans font-bold text-forest-ink text-base">
          Ensaios registrados{" "}
          <span className="text-lichen font-semibold text-app-body ml-1">
            ({total} {total === 1 ? "registro" : "registros"})
          </span>
        </h2>
        <div className="flex items-center gap-3 flex-wrap">
          <SegmentedControl
            options={ENSAIO_ETAPA_FILTER_OPTIONS.map((o) => ({
              value: o.value,
              label: o.label,
            }))}
            value={filtroEtapa}
            onChange={(v) =>
              patchSearchParams({ etapa: v === "todos" ? null : v, page: null })
            }
            ariaLabel="Filtrar por etapa"
          />
          <SegmentedControl
            options={ENSAIO_PARECER_FILTER_OPTIONS.map((o) => ({
              value: o.value,
              label: o.label,
            }))}
            value={filtroParecer}
            onChange={(v) =>
              patchSearchParams({ parecer: v === "todos" ? null : v, page: null })
            }
            ariaLabel="Filtrar por parecer"
          />
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/ensaios/${r.id}`)}
        emptyMessage={
          hasFilter
            ? "Nenhum ensaio com os filtros selecionados."
            : "Nenhum ensaio cadastrado. Use o formulário acima."
        }
        testId="ensaio-data-table"
      />

      {total > LISTAGEM_PAGE_SIZE && (
        <Pagination
          pagina={page}
          porPagina={LISTAGEM_PAGE_SIZE}
          total={total}
          onPaginaChange={(p) => patchSearchParams({ page: p === 1 ? null : String(p) })}
        />
      )}
    </div>
  );
}
