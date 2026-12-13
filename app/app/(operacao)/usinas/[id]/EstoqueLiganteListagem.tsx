"use client";

/**
 * EstoqueLiganteListagem — DataTable de saldo por (usina, ligante).
 *
 * Movida de /estoque-ligante no T-98 item 4 — aqui recebe só as linhas da
 * usina da página (filtradas no server). `"use client"` obrigatório:
 * `columns` carrega funções (accessor/render), mesmo motivo de
 * Lote/Nfe/EnsaioListagem.
 */

import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import type { EstoqueLiganteRow } from "@/lib/estoque_ligante/schema";
import { formatDecimalVariavel } from "@/lib/domain/format";

export interface EstoqueLiganteListagemProps {
  rows: EstoqueLiganteRow[];
}

export function EstoqueLiganteListagem({ rows }: EstoqueLiganteListagemProps) {
  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhum saldo calculado ainda
        </p>
        <p className="text-app-label text-lichen">
          Aparece aqui assim que uma NF-e ou lote com esta usina vinculada existir, ou após um
          ajuste manual.
        </p>
      </div>
    );
  }

  const columns: DataTableColumn<EstoqueLiganteRow>[] = [
    {
      key: "ligante",
      header: "Ligante",
      accessor: (r) => `${r.ligante_codigo} · ${r.ligante_nome}`,
    },
    {
      key: "saldo",
      header: "Saldo (t)",
      align: "right",
      width: "140px",
      render: (r) => (
        <span
          className={r.saldo_t < 0 ? "text-status-block-text font-semibold" : "text-forest-ink"}
          data-testid={`estoque-saldo-${r.usina_id}-${r.ligante_id}`}
        >
          {formatDecimalVariavel(r.saldo_t)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-3" data-testid="estoque-ligante-listagem">
      <h2 className="font-sans font-bold text-forest-ink text-base">
        Saldo de ligante por material{" "}
        <span className="text-lichen font-semibold text-app-body ml-1">
          ({rows.length} {rows.length === 1 ? "material" : "materiais"})
        </span>
      </h2>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => `${r.usina_id}:${r.ligante_id}`}
        emptyMessage="Nenhum saldo calculado ainda."
        testId="estoque-ligante-data-table"
      />
    </div>
  );
}
