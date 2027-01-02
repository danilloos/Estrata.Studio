"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Pagination } from "@/components/ui/Pagination";
import { formatDate, formatDecimalVariavel } from "@/lib/domain/format";
import { LISTAGEM_PAGE_SIZE } from "@/lib/domain/pagination";
import { usePatchSearchParams } from "@/lib/hooks/usePatchSearchParams";
import {
  NFE_FILTER_OPTIONS,
  type NfeFilterValue,
  type NfeListRow,
} from "@/lib/nfe/schema";

/**
 * NfeListagem (T-11)
 *
 * DataTable com filtro de status (SegmentedControl) e linhas clicáveis.
 * Click na linha navega para `/nfe/[id]` (T-12 — detalhe).
 *
 * T-64: filtro + paginação são query params (`?status=&page=`) — a página
 * server já entrega só a página/filtro pedidos (`lib/nfe/queries.ts`).
 */
export interface NfeListagemProps {
  rows: NfeListRow[];
  page: number;
  total: number;
  filtro: NfeFilterValue;
  /** Mapa de nfId → contagem de anexos (mostrado como proxy de "Lotes"
   *  até T-13 introduzir a coluna real). */
  anexoCount?: Map<string, number>;
  /** Mesma decisão da action (`podeEscrever`): só quem grava vê "Enviar arquivos". */
  podeEscrever?: boolean;
}

export function NfeListagem({ rows, page, total, filtro, anexoCount, podeEscrever = false }: NfeListagemProps) {
  const router = useRouter();
  const patchSearchParams = usePatchSearchParams();

  const columns: DataTableColumn<NfeListRow>[] = useMemo(
    () => [
      {
        key: "numero",
        header: "NF",
        accessor: (r) => r.numero,
        width: "140px",
      },
      {
        key: "fornecedor",
        header: "Fornecedor",
        accessor: (r) => r.fornecedor_nome ?? "—",
      },
      {
        key: "material",
        header: "Material",
        accessor: (r) => `${r.ligante_codigo} · ${r.ligante_nome}`,
      },
      {
        key: "data_nf",
        header: "Emissão",
        accessor: (r) => formatDate(r.data_nf),
        width: "120px",
      },
      {
        key: "quantidade_t",
        header: "Volume (t)",
        accessor: (r) => formatDecimalVariavel(r.quantidade_t),
        align: "right",
        width: "110px",
      },
      {
        key: "lotes",
        header: "Anexos",
        align: "center",
        width: "90px",
        render: (r) => {
          const count = anexoCount?.get(r.id) ?? 0;
          return (
            <span
              className={clsx(
                "inline-flex items-center justify-center min-w-[28px]",
                "px-2 py-0.5 rounded-full text-caption font-semibold",
                count > 0
                  ? "bg-status-ok-bg text-status-ok-text"
                  : "bg-parchment text-lichen"
              )}
              data-nfe-anexo-count={count}
              aria-label={`${count} anexo(s)`}
            >
              {count}
            </span>
          );
        },
      },
      {
        key: "status",
        header: "Status",
        width: "140px",
        render: (r) => <StatusBadge status={r.status} />,
      },
    ],
    [anexoCount]
  );

  return (
    <div className="space-y-3" data-testid="nfe-listagem">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-sans font-bold text-forest-ink text-base">
          Notas fiscais cadastradas{" "}
          <span className="text-lichen font-semibold text-body-sm ml-1">
            ({total} {total === 1 ? "registro" : "registros"})
          </span>
        </h2>
        <div className="flex items-center gap-3 flex-wrap">
          {podeEscrever && (
            <Link
              href="/nfe/importar"
              className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center"
              data-testid="nfe-enviar-arquivos"
            >
              Enviar arquivos
            </Link>
          )}
          <SegmentedControl
            options={NFE_FILTER_OPTIONS.map((o) => ({
              value: o.value,
              label: o.label,
            }))}
            value={filtro}
            onChange={(v) =>
              patchSearchParams({ status: v === "todos" ? null : v, page: null })
            }
            ariaLabel="Filtrar por status"
          />
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/nfe/${r.id}`)}
        emptyMessage={
          filtro === "todos"
            ? "Nenhuma NF-e cadastrada. Use o formulário acima."
            : `Nenhuma NF-e com status "${labelFor(filtro)}".`
        }
        testId="nfe-data-table"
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

// ---- helpers ----


function labelFor(v: NfeFilterValue): string {
  return NFE_FILTER_OPTIONS.find((o) => o.value === v)?.label ?? v;
}
