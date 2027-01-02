"use client";

import Link from "next/link";
import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SITUACAO_CONTRATO_BADGE, type SituacaoContrato } from "@/lib/domain/contrato";

/** Uma linha já formatada pela página: a tabela só desenha. */
export interface LinhaContrato {
  id: string;
  numero: string;
  empresa: string;
  vigencia: string;
  situacao: SituacaoContrato;
  total: string;
}

export function ContratosTabela({ linhas }: { linhas: LinhaContrato[] }) {
  return (
    <DataTable<LinhaContrato>
      ariaLabel="Contratos"
      testId="contratos-lista"
      rows={linhas}
      rowKey={(l) => l.id}
      columns={[
        {
          key: "numero",
          header: "Contrato",
          render: (l) => (
            <Link href={`/contratos/${l.id}`} className="inline-flex min-h-11 items-center font-semibold text-accent-700 underline underline-offset-2 lg:min-h-0">
              {l.numero}
            </Link>
          ),
        },
        { key: "empresa", header: "Empresa", accessor: (l) => l.empresa },
        { key: "vigencia", header: "Vigência", accessor: (l) => l.vigencia },
        {
          key: "situacao",
          header: "Situação",
          render: (l) => <StatusBadge status={SITUACAO_CONTRATO_BADGE[l.situacao].status} label={SITUACAO_CONTRATO_BADGE[l.situacao].label} />,
        },
        { key: "total", header: "Valor total", align: "right", accessor: (l) => l.total },
      ]}
    />
  );
}
