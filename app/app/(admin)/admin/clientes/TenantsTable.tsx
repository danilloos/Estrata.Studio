"use client";

import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import type { TenantRow } from "@/lib/admin/schema";

const STATUS_LABEL: Record<TenantRow["status"], string> = {
  ativo: "Ativo",
  suspenso: "Suspenso",
  cancelado: "Cancelado",
};

function StatusChip({ status }: { status: TenantRow["status"] }) {
  const cls =
    status === "ativo"
      ? "bg-status-ok-bg text-status-ok-text"
      : status === "suspenso"
      ? "bg-status-warn-bg text-status-warn-text"
      : "bg-status-block-bg text-status-block-text";
  return (
    <span className={`inline-block rounded-badge px-2.5 py-1 text-app-label ${cls}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

const COLS: DataTableColumn<TenantRow>[] = [
  { key: "nome", header: "Concessão", accessor: (t) => t.nome },
  { key: "slug", header: "Slug", accessor: (t) => t.slug },
  { key: "usuarios", header: "Usuários", align: "right", accessor: (t) => t.usuarios },
  { key: "projetos", header: "Projetos", align: "right", accessor: (t) => t.projetos },
  { key: "status", header: "Status", render: (t) => <StatusChip status={t.status} /> },
];

export function TenantsTable({ rows }: { rows: TenantRow[] }) {
  const router = useRouter();
  return (
    <DataTable
      columns={COLS}
      rows={rows}
      rowKey={(t) => t.id}
      onRowClick={(t) => router.push(`/admin/clientes/${t.id}`)}
      emptyMessage="Nenhuma concessão cadastrada."
    />
  );
}
