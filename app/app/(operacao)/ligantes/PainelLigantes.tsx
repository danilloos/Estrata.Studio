"use client";

import Link from "next/link";
import { cartaoCls } from "@/components/ui/cartaoCls";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { situacaoConta } from "@/lib/domain/ligante/conta";
import type { ContaVista, OpcoesPedido } from "@/lib/ligante_conta/schema";
import { diaMes, ROTULO_CONTA, STATUS_CONTA, textoT, type OpcaoDeChegada } from "@/lib/ligante_conta/status";
import { AvisoLeitura } from "./AcaoPanel";
import { AbrirContaPanel, ConfirmarChegadaPanel, NovoPedidoPanel } from "./Paineis";

export interface PainelLigantesProps {
  contas: ContaVista[];
  /** Usinas, obras, ligantes e fornecedores que a sessão pode pedir; nulo = a sessão não pede em nenhuma usina; `falha` = não foi possível ler. */
  opcoesPedido: OpcoesPedido | "falha" | null;
  opcoesChegada: OpcaoDeChegada[];
  /** A sessão pode confirmar chegada em alguma das usinas do painel. */
  podeReceber: boolean;
}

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
  {
    key: "saldo",
    header: "Saldo teórico",
    align: "right",
    render: (c) => (c.saldo ? <span className={c.saldo.saldoT < 0 ? "text-status-block-text" : undefined}>{textoT(c.saldo.saldoT)}</span> : "Sem saldo"),
  },
  { key: "caminho", header: "A caminho", align: "right", accessor: (c) => textoT(c.aCaminhoT) },
  { key: "minimo", header: "Mínimo", align: "right", accessor: (c) => (c.minimoT === null ? "Não definido" : textoT(c.minimoT)) },
  {
    key: "medicao",
    header: "Última medição",
    accessor: (c) => (c.saldo?.ultima ? `${diaMes(c.saldo.ultima.em)}, ${c.saldo.ultima.t === null ? "sem toneladas" : textoT(c.saldo.ultima.t)}` : "Nenhuma"),
  },
  {
    key: "situacao",
    header: "Situação",
    render: (c) => {
      const s = situacaoConta({ saldoT: c.saldo?.saldoT ?? null, minimoT: c.minimoT });
      return <StatusBadge status={STATUS_CONTA[s]} label={ROTULO_CONTA[s]} />;
    },
  },
];

/** Painel: uma linha por usina e ligante, com o saldo teórico, o que está a caminho e a situação da conta. */
export function PainelLigantes({ contas, opcoesPedido, opcoesChegada, podeReceber }: PainelLigantesProps) {
  return (
    <div className="space-y-4">
      {(podeReceber || opcoesPedido) && (
        <div className="flex flex-wrap items-center gap-3">
          {podeReceber && <ConfirmarChegadaPanel opcoes={opcoesChegada} />}
          {opcoesPedido === "falha" && <AvisoLeitura oQue="as opções de novo pedido" />}
          {opcoesPedido && opcoesPedido !== "falha" && (
            <>
              <AbrirContaPanel opcoes={opcoesPedido} />
              <NovoPedidoPanel opcoes={opcoesPedido} />
            </>
          )}
        </div>
      )}
      {contas.length === 0 ? (
        <div className={cartaoCls}>
          <EmptyState titulo="Nenhuma conta de ligante ainda" descricao="A conta de uma usina e de um ligante nasce no primeiro pedido, ou quando o gestor a abre sem pedido." />
        </div>
      ) : (
        <>
          <DataTable columns={COLUNAS} rows={contas} rowKey={(c) => c.id} ariaLabel="Contas de ligante" testId="painel-ligantes" />
          <ul className="list-disc space-y-1 pl-5 text-app-body text-lichen max-w-2xl">
            <li>O que está a caminho aparece ao lado e não entra no saldo.</li>
            <li>Saldo baixo ou negativo só avisa. A usina continua produzindo.</li>
            <li>A conta abre com a primeira medição do tanque, feita pelo gestor.</li>
          </ul>
        </>
      )}
    </div>
  );
}
