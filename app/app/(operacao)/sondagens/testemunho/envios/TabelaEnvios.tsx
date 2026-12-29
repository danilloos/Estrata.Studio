"use client";

import Link from "next/link";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { SituacaoEnvio } from "@/components/testemunho/SituacaoEnvio";
import { formatDate } from "@/lib/domain/format";
import { contar } from "@/lib/domain/testemunho/envio";
import type { EnvioLinha } from "@/lib/testemunho/envio";

const COLUNAS: DataTableColumn<EnvioLinha>[] = [
  {
    key: "codigo",
    header: "Guia",
    render: (e) => (
      <Link
        href={`/sondagens/testemunho/envios/${e.id}`}
        className="inline-flex min-h-[44px] items-center font-semibold whitespace-nowrap underline underline-offset-2"
      >
        {e.codigo}
      </Link>
    ),
  },
  { key: "data", header: "Data", accessor: (e) => formatDate(e.dataEnvio) },
  { key: "laboratorio", header: "Laboratório de destino", accessor: (e) => e.laboratorio ?? "Não informado" },
  // Envio cancelado não tem mais peça: as contagens ficam vazias, e o histórico está no detalhe.
  { key: "testemunhos", header: "Testemunhos", align: "right", accessor: (e) => (e.cancelado ? "" : e.testemunhos) },
  { key: "caixas", header: "Caixas", align: "right", accessor: (e) => (e.cancelado ? "" : e.caixas) },
  { key: "transportado", header: "Quem leva", accessor: (e) => e.transportadoPor },
  {
    key: "situacao",
    header: "Situação",
    render: (e) => (
      <>
        <SituacaoEnvio situacao={e.situacao} />
        {e.avisos > 0 && <span className="block text-app-label font-semibold text-status-warn-text">{contar(e.avisos, "aviso", "avisos")}</span>}
      </>
    ),
  },
];

export function TabelaEnvios({ envios }: { envios: EnvioLinha[] }) {
  return <DataTable columns={COLUNAS} rows={envios} rowKey={(e) => e.id} testId="tabela-envios" ariaLabel="Envios ao laboratório" />;
}
