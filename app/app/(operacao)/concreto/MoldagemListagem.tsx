"use client";

import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatDate, formatDecimal } from "@/lib/domain/format";

export interface MoldagemLinhaLista {
  id: string;
  codigo: string;
  dataMoldagem: string;
  peca: string;
  obra: string | null;
  fckMpa: number | string;
  cilindros: number;
  comFicha: number;
}

const colunas: DataTableColumn<MoldagemLinhaLista>[] = [
  { key: "codigo", header: "Código", render: (r) => <span className="font-mono font-semibold text-forest-ink whitespace-nowrap">{r.codigo}</span> },
  { key: "data", header: "Data da moldagem", accessor: (r) => formatDate(r.dataMoldagem) ?? "—" },
  { key: "peca", header: "Peça concretada", accessor: (r) => r.peca },
  { key: "obra", header: "Obra", accessor: (r) => r.obra ?? "—" },
  {
    key: "fck",
    header: "fck",
    align: "right",
    render: (r) => <span className="font-mono whitespace-nowrap">{formatDecimal(Number(r.fckMpa))} MPa</span>,
  },
  { key: "cilindros", header: "Cilindros", align: "right", accessor: (r) => String(r.cilindros) },
  {
    key: "fichas",
    header: "Com ficha de rompimento",
    align: "right",
    render: (r) => (
      <span className="whitespace-nowrap">
        {r.comFicha} de {r.cilindros}
      </span>
    ),
  },
];

/** Lista das moldagens: a linha inteira abre a moldagem (Tab + Enter, padrão `DataTable`). */
export function MoldagemListagem({ rows }: { rows: MoldagemLinhaLista[] }) {
  const router = useRouter();
  return (
    <DataTable
      columns={colunas}
      rows={rows}
      rowKey={(r) => r.id}
      onRowClick={(r) => router.push(`/concreto/${r.id}`)}
      emptyMessage="Nenhuma moldagem cadastrada."
      testId="moldagem-data-table"
    />
  );
}
