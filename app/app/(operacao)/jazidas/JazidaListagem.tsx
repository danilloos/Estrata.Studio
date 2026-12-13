"use client";

/**
 * JazidaListagem — DataTable de jazidas/pedreiras.
 *
 * `"use client"` obrigatório: `columns` carrega funções (render) —
 * mesmo motivo de PatioListagem.
 */

import Link from "next/link";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import {
  JAZIDA_TIPO_LABEL,
  JAZIDA_CONFIANCA_LABEL,
  type JazidaListRow,
} from "@/lib/jazida/schema";

export interface JazidaListagemProps {
  rows: JazidaListRow[];
}

export function JazidaListagem({ rows }: JazidaListagemProps) {
  if (rows.length === 0) {
    return (
      <div className="rounded-card bg-paper elev-lattice p-8 text-center">
        <p className="font-display text-app-card text-forest-ink mb-1">
          Nenhuma jazida cadastrada ainda
        </p>
        <p className="text-app-label text-lichen">
          Cadastre acima para começar a registrar pontos de coleta e estudos.
        </p>
      </div>
    );
  }

  const columns: DataTableColumn<JazidaListRow>[] = [
    {
      key: "codigo",
      header: "Código",
      render: (r) => (
        <Link
          href={`/jazidas/${r.id}`}
          className="text-forest-ink underline-offset-2 hover:underline"
          data-testid={`jazida-link-${r.id}`}
        >
          {r.codigo}
        </Link>
      ),
      accessor: (r) => r.codigo,
    },
    { key: "nome", header: "Nome", accessor: (r) => r.nome_curto },
    { key: "tipo", header: "Tipo", accessor: (r) => JAZIDA_TIPO_LABEL[r.tipo] },
    {
      key: "local",
      header: "Local",
      accessor: (r) =>
        [r.municipio, r.uf].filter(Boolean).join("/ ") || "Não identificado",
    },
    {
      key: "km",
      header: "KM",
      align: "right",
      accessor: (r) => (r.km_ref !== null ? String(r.km_ref) : "—"),
    },
    {
      key: "volume",
      header: "Volume (m³)",
      align: "right",
      render: (r) => (
        <span data-testid={`jazida-volume-${r.id}`}>
          {r.volume_aproveitavel_m3 !== null
            ? r.volume_aproveitavel_m3.toLocaleString("pt-BR", {
                maximumFractionDigits: 3,
              })
            : "—"}
        </span>
      ),
      accessor: (r) => r.volume_aproveitavel_m3?.toString() ?? "—",
    },
    {
      key: "confianca",
      header: "Confiança loc.",
      accessor: (r) => JAZIDA_CONFIANCA_LABEL[r.confianca_localizacao],
    },
  ];

  return (
    <div className="space-y-3" data-testid="jazida-listagem">
      <h2 className="font-display text-app-card text-forest-ink">
        Jazidas cadastradas{" "}
        <span className="text-lichen font-medium text-app-label ml-1">
          ({rows.length} {rows.length === 1 ? "registro" : "registros"})
        </span>
      </h2>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        emptyMessage="Nenhuma jazida cadastrada ainda."
        testId="jazida-data-table"
      />
    </div>
  );
}
