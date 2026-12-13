"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Pagination } from "@/components/ui/Pagination";
import { usePatchSearchParams } from "@/lib/hooks/usePatchSearchParams";
import { LISTAGEM_PAGE_SIZE } from "@/lib/domain/pagination";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  TIPOS_ENSAIO_CAMPO,
  TIPO_ENSAIO_CAMPO_LABEL,
  type TipoEnsaioCampo,
} from "@/lib/ensaio_campo/status";
import { formatKmRange, formatData } from "@/lib/trecho/format";
import type { EnsaioCampoListRow } from "@/lib/ensaio_campo/schema";
import type { StatusBadgeStatus } from "@/components/ui/StatusBadge";

/**
 * EnsaioCampoListagem (T-30)
 *
 * DataTable com filtro (SegmentedControl de tipo_ensaio) e linhas clicáveis.
 * Click na linha navega para `/ensaios_campo/[id]` (detalhe).
 *
 * Colunas:
 *   Data | Tipo | Trecho | CPs | Conformidade
 *
 * Conformidade: agregado dos CPs — "conforme" (todos ok), "reprovado" (algum
 * abaixo da meta R5), "sem_dado" (densidades não informadas).
 *
 * Espelha o padrão de EnsaioListagem (filtros client-side + DataTable +
 * onRowClick).
 */
type FiltroTipo = "todos" | TipoEnsaioCampo;

export interface EnsaioCampoListagemProps {
  rows: EnsaioCampoListRow[];
  /**
   * T-49: paginação + filtro viraram server state (`?pageCampo=&tipoCampo=`).
   *
   * O filtro de tipo ERA client-side. Com o recorte da página no servidor
   * isso viraria mentira: "Densidade" filtraria só os 50 da página e o
   * usuário concluiria que não existem mais. Mesmo desenho da aba
   * Laboratório, que já filtra por etapa/parecer no servidor.
   */
  page?: number;
  /** Total sob o filtro corrente (count exato), não o tamanho da página. */
  total?: number;
  filtroTipo?: FiltroTipo;
}

function conformidadeToBadge(
  c: EnsaioCampoListRow["conformidade"]
): StatusBadgeStatus {
  switch (c) {
    case "conforme":
      return "conforme";
    case "reprovado":
      return "reprovado";
    case "sem_dado":
    default:
      return "rascunho";
  }
}

function conformidadeLabel(
  c: EnsaioCampoListRow["conformidade"]
): string {
  switch (c) {
    case "conforme":
      return "Conforme";
    case "reprovado":
      return "Reprovado";
    case "sem_dado":
    default:
      return "Sem dado";
  }
}

export function EnsaioCampoListagem({
  rows,
  page = 1,
  total,
  filtroTipo = "todos",
}: EnsaioCampoListagemProps) {
  const router = useRouter();
  const patchSearchParams = usePatchSearchParams();
  const totalRegistros = total ?? rows.length;

  // T-49: sem filtro client-side — o servidor já devolve a página certa sob
  // o filtro certo. Manter o `.filter()` aqui esconderia linha da própria
  // página e mascararia divergência entre o pedido e a query.
  const filtered = rows;

  const columns: DataTableColumn<EnsaioCampoListRow>[] = useMemo(
    () => [
      {
        key: "data_ensaio",
        header: "Data",
        accessor: (r) => formatData(r.data_ensaio),
        width: "120px",
      },
      {
        key: "tipo_ensaio",
        header: "Tipo",
        accessor: (r) => TIPO_ENSAIO_CAMPO_LABEL[r.tipo_ensaio],
      },
      {
        key: "trecho",
        header: "Segmento",
        accessor: (r) =>
          `${r.trecho_rodovia} ${formatKmRange(
            r.trecho_km_inicial,
            r.trecho_km_final
          )}`,
      },
      {
        key: "cp_count",
        header: "CPs",
        accessor: (r) => String(r.cp_count),
        width: "80px",
      },
      {
        key: "conformidade",
        header: "Conformidade",
        width: "150px",
        render: (r) => (
          <StatusBadge
            status={conformidadeToBadge(r.conformidade)}
            label={conformidadeLabel(r.conformidade)}
          />
        ),
      },
    ],
    []
  );

  const filtroOptions = [
    { value: "todos" as const, label: "Todos" },
    ...TIPOS_ENSAIO_CAMPO.map((t) => ({
      value: t,
      label: TIPO_ENSAIO_CAMPO_LABEL[t],
    })),
  ];

  return (
    <div className="space-y-3" data-testid="ensaio-campo-listagem">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-sans font-bold text-forest-ink text-base">
          Ensaios de campo registrados{" "}
          <span className="text-lichen font-semibold text-app-body ml-1">
            ({totalRegistros}{" "}
            {totalRegistros === 1 ? "registro" : "registros"})
          </span>
        </h2>
        <SegmentedControl
          options={filtroOptions}
          value={filtroTipo}
          onChange={(v) =>
            patchSearchParams({
              tipoCampo: v === "todos" ? null : v,
              pageCampo: null, // trocar filtro volta pra página 1
            })
          }
          ariaLabel="Filtrar por tipo de ensaio"
        />
      </div>

      <DataTable
        columns={columns}
        rows={filtered}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/ensaios_campo/${r.id}`)}
        emptyMessage={
          filtroTipo !== "todos"
            ? "Nenhum ensaio com o filtro selecionado."
            : "Nenhum ensaio de campo cadastrado. Use o formulário acima."
        }
        testId="ensaio-campo-data-table"
      />
      {totalRegistros > LISTAGEM_PAGE_SIZE && (
        <Pagination
          pagina={page}
          porPagina={LISTAGEM_PAGE_SIZE}
          total={totalRegistros}
          onPaginaChange={(p) =>
            patchSearchParams({ pageCampo: p === 1 ? null : String(p) })
          }
        />
      )}
    </div>
  );
}
