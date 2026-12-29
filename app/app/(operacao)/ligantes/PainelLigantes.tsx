"use client";

import Link from "next/link";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatDecimalAte } from "@/lib/domain/format";
import type { ContaVista, OpcoesPedido } from "@/lib/ligante_conta/schema";
import type { OpcaoDeChegada } from "@/lib/ligante_conta/status";
import { ConfirmarChegadaPanel, NovoPedidoPanel } from "./Paineis";

export interface PainelLigantesProps {
  contas: ContaVista[];
  /** Usinas, obras, ligantes e fornecedores que a sessão pode pedir; nulo = a sessão não pede em nenhuma usina. */
  opcoesPedido: OpcoesPedido | null;
  opcoesChegada: OpcaoDeChegada[];
  /** A sessão pode confirmar chegada em alguma das usinas do painel. */
  podeReceber: boolean;
}

const t = (n: number) => `${formatDecimalAte(n, 3)} t`;

const COLUNAS: DataTableColumn<ContaVista>[] = [
  {
    key: "conta",
    header: "Usina e ligante",
    render: (c) => (
      <Link href={`/ligantes/${c.id}`} className="inline-flex min-h-11 items-center font-semibold text-forest-ink underline underline-offset-2">
        {c.usinaNome}, {c.liganteNome}
      </Link>
    ),
  },
  { key: "saldo", header: "Saldo teórico", accessor: () => "Sem saldo" },
  { key: "caminho", header: "A caminho", align: "right", accessor: (c) => <span className="tnum">{t(c.aCaminhoT)}</span> },
  { key: "minimo", header: "Mínimo", align: "right", accessor: (c) => (c.minimoT === null ? "Não definido" : <span className="tnum">{t(c.minimoT)}</span>) },
  { key: "situacao", header: "Situação", render: () => <StatusBadge status="nao_iniciada" label="Conta não aberta" /> },
];

/** Painel: uma linha por usina e ligante. O saldo ainda não abre: só o que está a caminho e o mínimo. */
export function PainelLigantes({ contas, opcoesPedido, opcoesChegada, podeReceber }: PainelLigantesProps) {
  return (
    <div className="space-y-4">
      {(podeReceber || opcoesPedido) && (
        <div className="flex flex-wrap items-center gap-3">
          {podeReceber && <ConfirmarChegadaPanel opcoes={opcoesChegada} />}
          {opcoesPedido && <NovoPedidoPanel opcoes={opcoesPedido} />}
        </div>
      )}
      {contas.length === 0 ? (
        <div className="rounded-card bg-section-registry elev-lattice">
          <EmptyState titulo="Nenhuma conta de ligante ainda" descricao="A conta de uma usina e de um ligante nasce no primeiro pedido." />
        </div>
      ) : (
        <DataTable columns={COLUNAS} rows={contas} rowKey={(c) => c.id} ariaLabel="Contas de ligante" testId="painel-ligantes" />
      )}
    </div>
  );
}
