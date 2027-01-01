"use client";

/**
 * TransferenciaRapListagem — DataTable de transferências de RAP (T-98).
 * Espelha `FresagemListagem.tsx`.
 */

import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { usePatchSearchParams } from "@/lib/hooks/usePatchSearchParams";
import { LISTAGEM_PAGE_SIZE } from "@/lib/domain/pagination";
import type { TransferenciaRapRow } from "@/lib/transferencia_rap/schema";
import { formatDate } from "@/lib/domain/format";
import { CancelarRegistro } from "@/components/cancelamento/CancelarRegistro";
import { MassaDoFresado } from "@/components/fresado/MassaDoFresado";
import { textoQuantidade } from "@/lib/fresado/medida";

export interface TransferenciaRapListagemProps {
  rows: TransferenciaRapRow[];
  /** T-49: paginação server-side — `?page=` na URL, padrão de `LoteListagem`. */
  page?: number;
  /** Total de registros da obra (count exato), não o tamanho da página. */
  total?: number;
  /** Registros que esta pessoa pode cancelar (`quemCancela`, decidido na página). */
  cancelaveis?: string[];
}

export function TransferenciaRapListagem({
  rows,
  page = 1,
  total,
  cancelaveis = [],
}: TransferenciaRapListagemProps) {
  const patchSearchParams = usePatchSearchParams();
  const totalRegistros = total ?? rows.length;
  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhuma transferência registrada ainda
        </p>
        <p className="text-app-label text-lichen">
          Registre uma transferência acima quando RAP for levado de uma pilha de estrada pra usina.
        </p>
      </div>
    );
  }

  const columns: DataTableColumn<TransferenciaRapRow>[] = [
    { key: "data", header: "Data", width: "110px", accessor: (r) => formatDate(r.data) },
    { key: "hora", header: "Hora", width: "80px", accessor: (r) => r.hora?.slice(0, 5) ?? "—" },
    { key: "origem", header: "Pilha de origem", accessor: (r) => r.pilha_origem_nome },
    { key: "destino", header: "Usina de destino", accessor: (r) => r.usina_destino_nome },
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
      key: "acao",
      header: "",
      render: (r) =>
        cancelaveis.includes(r.id) ? (
          <CancelarRegistro
            tabela="transferencia_rap"
            id={r.id}
            rotulo="Cancelar transferência"
            titulo={`Cancelar a transferência de ${formatDate(r.data)}`}
            efeito="A quantidade volta para a pilha de origem e sai do saldo da usina."
          />
        ) : (
          r.cancelamento_motivo && <span className="text-app-label text-lichen">Motivo: {r.cancelamento_motivo}</span>
        ),
    },
  ];

  return (
    <div className="space-y-3" data-testid="transferencias-rap-listagem">
      <h2 className="font-sans font-bold text-forest-ink text-base">
        Transferências registradas{" "}
        <span className="text-lichen font-semibold text-app-body ml-1">
          ({totalRegistros} {totalRegistros === 1 ? "registro" : "registros"})
        </span>
      </h2>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        emptyMessage="Nenhuma transferência registrada ainda."
        testId="transferencias-rap-data-table"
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
