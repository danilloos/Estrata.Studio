"use client";

/**
 * TanqueListagem — DataTable de tanques da usina (T-104), saldo/nível
 * calculados via `vw_estoque_tanque_saldo`. Mesmo padrão de
 * `EstoqueLiganteListagem` (drill-down T-98 item 4).
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { calcNivelPct, type TanqueLiganteRow } from "@/lib/tanque_ligante/schema";
import { desativarTanqueLiganteAction } from "./actions";
import { formatDecimalVariavel } from "@/lib/domain/format";

export interface TanqueListagemProps {
  usinaId: string;
  rows: TanqueLiganteRow[];
}

export function TanqueListagem({ usinaId, rows }: TanqueListagemProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const podeEscrever = usePodeEscrever();
  const [desativando, setDesativando] = useState<string | null>(null);

  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhum tanque cadastrado
        </p>
        <p className="text-app-label text-lichen">
          Cadastre os tanques físicos desta usina para acompanhar saldo e nível por tanque.
        </p>
      </div>
    );
  }

  function onDesativar(tanqueId: string) {
    setDesativando(tanqueId);
    startTransition(() => {
      void desativarTanqueLiganteAction(usinaId, tanqueId).finally(() => {
        setDesativando(null);
        router.refresh();
      });
    });
  }

  const columns: DataTableColumn<TanqueLiganteRow>[] = [
    {
      key: "codigo",
      header: "Tanque",
      render: (r) => (
        <span className="font-semibold text-forest-ink">
          {r.codigo}
          {!r.ativo && <span className="text-lichen font-normal"> · inativo</span>}
        </span>
      ),
    },
    {
      key: "ligante",
      header: "Ligante",
      accessor: (r) => `${r.ligante_codigo} · ${r.ligante_nome}`,
    },
    {
      key: "saldo",
      header: "Saldo (t)",
      align: "right",
      width: "120px",
      render: (r) => (
        <span
          className={r.saldo_t < 0 ? "text-status-block-text font-semibold" : "text-forest-ink"}
          data-testid={`tanque-saldo-${r.tanque_id}`}
        >
          {formatDecimalVariavel(r.saldo_t)}
        </span>
      ),
    },
    {
      key: "nivel",
      header: "Nível",
      width: "180px",
      render: (r) => <NivelBar row={r} />,
    },
    {
      key: "acoes",
      header: "",
      width: "90px",
      render: (r) =>
        podeEscrever && r.ativo ? (
          <button
            type="button"
            onClick={() => onDesativar(r.tanque_id)}
            disabled={pending}
            className="text-caption font-semibold text-lichen hover:text-status-block-text disabled:opacity-50"
            data-testid={`tanque-desativar-${r.tanque_id}`}
          >
            {desativando === r.tanque_id ? "Desativando…" : "Desativar"}
          </button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-3" data-testid="tanque-listagem">
      <h2 className="font-sans font-bold text-forest-ink text-base">
        Tanques{" "}
        <span className="text-lichen font-semibold text-app-body ml-1">
          ({rows.length} {rows.length === 1 ? "tanque" : "tanques"})
        </span>
      </h2>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.tanque_id}
        emptyMessage="Nenhum tanque cadastrado."
        testId="tanque-data-table"
      />
    </div>
  );
}

function NivelBar({ row }: { row: TanqueLiganteRow }) {
  const pct = calcNivelPct(row);
  if (pct === null) {
    return (
      <span className="text-caption text-lichen" data-testid={`tanque-nivel-${row.tanque_id}`}>
        sem densidade configurada
      </span>
    );
  }
  return (
    <div className="flex items-center gap-2" data-testid={`tanque-nivel-${row.tanque_id}`}>
      <div className="flex-1 h-2 rounded-full bg-parchment overflow-hidden">
        <div
          className={pct > 95 ? "h-full bg-status-block-dot" : "h-full bg-accent-500"}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-caption text-lichen tabular-nums w-10 text-right">
        {pct.toFixed(0)}%
      </span>
    </div>
  );
}
