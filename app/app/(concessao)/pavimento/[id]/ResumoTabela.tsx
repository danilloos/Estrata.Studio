"use client";

import Link from "next/link";
import { DataTable } from "@/components/ui/DataTable";

/** Uma linha do resumo, já formatada pela página. Os km são de faixa: cada faixa medida conta o seu trecho. */
export interface LinhaResumo {
  chave: string;
  parametro: string;
  rodovia: string;
  sentido: string;
  pista: string;
  faixa: string;
  lidos: string;
  atende: string;
  emRisco: string;
  naoAtende: string;
  semLeitura: string;
  semLimite: string;
  href: string;
  /** Texto para leitor de tela: a qual trecho o link pertence. */
  descricao: string;
}

export function ResumoTabela({ linhas }: { linhas: LinhaResumo[] }) {
  return (
    <DataTable<LinhaResumo>
      ariaLabel="Resumo por parâmetro, sentido e faixa"
      testId="pavimento-resumo"
      rows={linhas}
      rowKey={(l) => l.chave}
      columns={[
        { key: "parametro", header: "Parâmetro", accessor: (l) => l.parametro },
        { key: "rodovia", header: "Rodovia", accessor: (l) => l.rodovia },
        { key: "sentido", header: "Sentido", accessor: (l) => l.sentido },
        { key: "pista", header: "Pista", accessor: (l) => l.pista },
        { key: "faixa", header: "Faixa", accessor: (l) => l.faixa },
        { key: "lidos", header: "Lidos (km)", align: "right", accessor: (l) => l.lidos },
        { key: "atende", header: "Atende (km)", align: "right", accessor: (l) => l.atende },
        { key: "risco", header: "Em risco (km)", align: "right", accessor: (l) => l.emRisco },
        { key: "nao", header: "Não atende (km)", align: "right", accessor: (l) => l.naoAtende },
        { key: "sem", header: "Sem leitura (km)", align: "right", accessor: (l) => l.semLeitura },
        { key: "semlim", header: "Sem limite (km)", align: "right", accessor: (l) => l.semLimite },
        {
          key: "ver",
          header: "Segmentos",
          render: (l) => (
            <Link
              href={l.href}
              aria-label={`Ver segmentos: ${l.descricao}`}
              className="inline-flex min-h-11 items-center whitespace-nowrap font-semibold text-accent-700 underline underline-offset-2 lg:min-h-0"
            >
              Ver segmentos
            </Link>
          ),
        },
      ]}
    />
  );
}
