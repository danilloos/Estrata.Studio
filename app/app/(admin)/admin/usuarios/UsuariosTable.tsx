"use client";

import { ConfereIcon } from "@/components/icons/sinais";
import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatDate } from "@/lib/domain/format";
import type { UsuarioRow } from "@/lib/admin/schema";
import { AcessoBadge } from "./AcessoBadge";

const COLS: DataTableColumn<UsuarioRow>[] = [
  { key: "nome", header: "Nome", accessor: (u) => u.nome ?? "—" },
  { key: "email", header: "E-mail", accessor: (u) => u.email ?? "—" },
  {
    key: "admin",
    header: "Admin",
    align: "center",
    render: (u) =>
      u.is_tenant_admin ? (
        <ConfereIcon role="img" aria-hidden={undefined} aria-label="sim" className="inline text-status-ok-text" />
      ) : (
        <span className="text-mist">—</span>
      ),
  },
  {
    key: "projetos",
    header: "Projetos",
    accessor: (u) =>
      u.memberships.length > 0
        ? u.memberships.map((m) => m.projeto_nome).join(", ")
        : "—",
  },
  {
    key: "estado",
    header: "Acesso",
    render: (u) => <AcessoBadge usuario={u} />,
  },
  {
    key: "ultimo_acesso",
    header: "Último acesso",
    accessor: (u) => (u.ultimo_acesso ? formatDate(u.ultimo_acesso) : "nunca"),
  },
];

export function UsuariosTable({ rows }: { rows: UsuarioRow[] }) {
  const router = useRouter();
  return (
    <DataTable
      columns={COLS}
      rows={rows}
      rowKey={(u) => u.id}
      onRowClick={(u) => router.push(`/admin/usuarios/${u.id}`)}
      emptyMessage="Nenhum usuário neste cliente."
    />
  );
}
