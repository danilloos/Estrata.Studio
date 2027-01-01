"use client";

import Link from "next/link";
import { DataTable } from "@/components/ui/DataTable";

/** Uma linha já formatada pela página: a tabela só desenha. */
export interface LinhaCampanha {
  id: string;
  nome: string;
  executora: string;
  periodo: string;
  naoAtende: string;
}

export function CampanhasTabela({ linhas }: { linhas: LinhaCampanha[] }) {
  return (
    <DataTable<LinhaCampanha>
      ariaLabel="Campanhas de monitoração do pavimento"
      testId="pavimento-campanhas"
      rows={linhas}
      rowKey={(l) => l.id}
      columns={[
        {
          key: "nome",
          header: "Campanha",
          render: (l) => (
            <Link href={`/pavimento/${l.id}`} className="inline-flex min-h-11 items-center font-semibold text-accent-700 underline underline-offset-2 lg:min-h-0">
              {l.nome}
            </Link>
          ),
        },
        { key: "executora", header: "Executora", accessor: (l) => l.executora },
        { key: "periodo", header: "Período", accessor: (l) => l.periodo },
        { key: "nao", header: "Km de faixa que não atendem", accessor: (l) => l.naoAtende },
      ]}
    />
  );
}
