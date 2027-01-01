"use client";

/**
 * FresagemListagem — DataTable de fresagens. `"use client"` obrigatório
 * (columns carrega funções) — mesmo motivo de PatioListagem.
 */

import Link from "next/link";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { usePatchSearchParams } from "@/lib/hooks/usePatchSearchParams";
import { LISTAGEM_PAGE_SIZE } from "@/lib/domain/pagination";
import type { FresagemRow } from "@/lib/fresagem/schema";
import { formatDate } from "@/lib/domain/format";
import { MassaDoFresado } from "@/components/fresado/MassaDoFresado";
import { textoQuantidade } from "@/lib/fresado/medida";

export interface FresagemListagemProps {
  rows: FresagemRow[];
  /** T-49: paginação server-side — `?page=` na URL, padrão de `LoteListagem`. */
  page?: number;
  /** Total de registros da obra (count exato), não o tamanho da página. */
  total?: number;
}

export function FresagemListagem({ rows, page = 1, total }: FresagemListagemProps) {
  const patchSearchParams = usePatchSearchParams();
  const totalRegistros = total ?? rows.length;
  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhuma fresagem registrada ainda
        </p>
        <p className="text-app-label text-lichen">
          Registre a fresagem acima para começar a alimentar o saldo dos pátios.
        </p>
      </div>
    );
  }

  const columns: DataTableColumn<FresagemRow>[] = [
    {
      key: "data",
      header: "Data",
      width: "110px",
      accessor: (r) => formatDate(r.data),
    },
    {
      key: "local",
      header: "Origem",
      accessor: (r) => `${r.rodovia} · KM ${r.km_inicial}–${r.km_final}`,
    },
    { key: "empreiteira", header: "Empresa", accessor: (r) => r.empreiteira_nome },
    { key: "equipamento", header: "Equipamento", accessor: (r) => r.equipamento_codigo },
    { key: "destino", header: "Destino", accessor: (r) => r.destino_nome },
    {
      key: "quantidade",
      header: "Medido",
      align: "right",
      accessor: (r) => textoQuantidade(r),
    },
    {
      key: "massa",
      header: "Massa",
      align: "right",
      render: (r) => <MassaDoFresado registro={r} />,
    },
    { key: "placa", header: "Placa", width: "100px", accessor: (r) => r.placa_caminhao },
    {
      key: "detalhe",
      header: "",
      width: "64px",
      render: (r) => (
        <Link href={`/fresagem/${r.id}`} className="text-accent-700 underline underline-offset-2" data-testid={`fresagem-link-${r.id}`}>
          Abrir
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-3" data-testid="fresagem-listagem">
      <h2 className="font-sans font-bold text-forest-ink text-base">
        Fresagens registradas{" "}
        <span className="text-lichen font-semibold text-app-body ml-1">
          ({totalRegistros} {totalRegistros === 1 ? "registro" : "registros"})
        </span>
      </h2>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        emptyMessage="Nenhuma fresagem registrada ainda."
        testId="fresagem-data-table"
      />
      {totalRegistros > LISTAGEM_PAGE_SIZE && (
        <Pagination
          pagina={page}
          porPagina={LISTAGEM_PAGE_SIZE}
          total={totalRegistros}
          onPaginaChange={(p) => patchSearchParams({ page: p === 1 ? null : String(p) })}
        />
      )}
    </div>
  );
}
