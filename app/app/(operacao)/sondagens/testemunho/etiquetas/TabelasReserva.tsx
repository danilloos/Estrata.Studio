"use client";

import Link from "next/link";
import { ImprimirIcon } from "@/components/icons/acao";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatDate } from "@/lib/domain/format";
import type { LoteReserva, ReservaLinha } from "@/lib/domain/testemunho/reserva";
import { AnularCodigo } from "./AnularCodigo";

/** Tabelas da tela de etiquetas. No cliente porque a `DataTable` recebe funções, que a página do servidor não passa. */

const linkImprimir = "btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]";

const COLUNAS_LOTES: DataTableColumn<LoteReserva>[] = [
  { key: "data", header: "Reservado em", accessor: (l) => formatDate(l.reservadoEm) },
  { key: "codigos", header: "Códigos", accessor: (l) => (l.total === 1 ? l.de : `${l.de} a ${l.ate}`) },
  { key: "livres", header: "Livres", align: "right", accessor: (l) => l.livres },
  { key: "usados", header: "Usados", align: "right", accessor: (l) => l.usados },
  { key: "anulados", header: "Anulados", align: "right", accessor: (l) => l.anulados },
  {
    key: "imprimir",
    header: "Etiquetas",
    render: (l) => (
      <Link href={`/etiquetas/testemunho?lote=${l.loteId}`} className={linkImprimir}>
        <ImprimirIcon aria-hidden="true" />
        Imprimir
      </Link>
    ),
  },
];

const COLUNAS_SEM_USO: DataTableColumn<ReservaLinha>[] = [
  { key: "codigo", header: "Código", accessor: (r) => r.codigo },
  { key: "data", header: "Reservado em", accessor: (r) => formatDate(r.reservado_em) },
  {
    key: "acoes",
    header: "Ações",
    render: (r) => (
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/etiquetas/testemunho?reserva=${r.id}`} className={linkImprimir}>
          <ImprimirIcon aria-hidden="true" />
          Imprimir
        </Link>
        <AnularCodigo reservaId={r.id} codigo={r.codigo} />
      </div>
    ),
  },
];

export function TabelaLotes({ lotes }: { lotes: LoteReserva[] }) {
  return (
    <DataTable
      columns={COLUNAS_LOTES}
      rows={lotes}
      rowKey={(l) => l.loteId}
      testId="lotes-reserva"
      ariaLabel="Lotes de códigos reservados, com rolagem lateral"
    />
  );
}

export function TabelaSemUso({ linhas }: { linhas: ReservaLinha[] }) {
  return (
    <DataTable
      columns={COLUNAS_SEM_USO}
      rows={linhas}
      rowKey={(r) => r.id}
      emptyMessage="Nenhum código parado há mais de 30 dias."
      testId="sem-uso"
      ariaLabel="Códigos reservados sem uso, com rolagem lateral"
    />
  );
}
