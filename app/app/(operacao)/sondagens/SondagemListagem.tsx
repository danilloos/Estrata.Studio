"use client";

import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import { formatKm } from "@/lib/trecho/format";
import { ORIGEM_DADO_ROTULO, TIPO_ROTULO } from "@/lib/sondagem/status";
import type { SondagemListRow } from "@/lib/sondagem/schema";
import { COR_TIPO } from "@/components/sondagem/cores";

/**
 * Listagem do acervo — SPECS §Sondagens §7. Linha inteira abre o detalhe
 * (teclado: Tab + Enter, padrão `DataTable`); a caixa da 1ª coluna seleciona
 * o furo para o perfil longitudinal — o caminho acessível da seleção do mapa.
 * Foco numa linha (Tab) destaca o furo no mapa (`onDestacar`, balão do furo);
 * Enter continua abrindo o detalhe, e o balão tem o mesmo link.
 */

export function rotuloKm(r: Pick<SondagemListRow, "rodovia" | "km">): string {
  if (r.km === null) return r.rodovia ? `${r.rodovia} · fora da malha` : "Fora da malha";
  return `${r.rodovia ?? ""} · ${formatKm(r.km)}`;
}

export interface SondagemListagemProps {
  rows: SondagemListRow[];
  selecionados: ReadonlySet<string>;
  onAlternar: (id: string) => void;
  /** Furo com foco na lista (null ao sair): o mapa mostra o balão. */
  onDestacar?: (id: string | null) => void;
}

export function SondagemListagem({ rows, selecionados, onAlternar, onDestacar }: SondagemListagemProps) {
  const router = useRouter();

  const columns: DataTableColumn<SondagemListRow>[] = [
    {
      key: "sel",
      header: <span className="sr-only">Selecionar para o perfil</span>,
      width: "44px",
      render: (r) => (
        // A linha é um botão (abre o detalhe): clique e tecla na caixa não podem subir até ela.
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="flex">
          <input
            type="checkbox"
            checked={selecionados.has(r.id)}
            onChange={() => onAlternar(r.id)}
            aria-label={`Selecionar ${r.codigo} para o perfil longitudinal`}
            className="h-5 w-5 accent-forest-ink"
          />
        </span>
      ),
    },
    {
      key: "codigo",
      header: "Código",
      render: (r) => (
        <>
          <span className="font-mono font-semibold text-forest-ink">{r.codigo}</span>
          {r.codigo_provisorio && r.codigo_provisorio !== r.codigo ? (
            <span className="block text-xs text-lichen">
              Em campo: <span className="font-mono">{r.codigo_provisorio}</span>
            </span>
          ) : null}
        </>
      ),
    },
    {
      key: "tipo",
      header: "Tipo",
      render: (r) => (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span aria-hidden className="w-2 h-2 rounded-full shrink-0" style={{ background: COR_TIPO[r.tipo] }} />
          {TIPO_ROTULO[r.tipo]}
        </span>
      ),
    },
    {
      key: "km",
      header: "Rodovia · km",
      render: (r) => <span className="font-mono whitespace-nowrap">{rotuloKm(r)}</span>,
    },
    {
      key: "prof",
      header: "Prof. final",
      align: "right",
      render: (r) => <span className="font-mono whitespace-nowrap">{formatDecimal(r.prof_final_m)} m</span>,
    },
    { key: "data", header: "Data", accessor: (r) => formatDate(r.data_fim) ?? "—" },
    {
      key: "status",
      header: "Status",
      render: (r) =>
        r.status === "conferida" ? <StatusBadge status="conforme" label="Conferida" /> : <StatusBadge status="rascunho" />,
    },
    { key: "executora", header: "Executora", accessor: (r) => r.executora ?? "—" },
    { key: "origem", header: "Origem", accessor: (r) => ORIGEM_DADO_ROTULO[r.origem_dado] ?? "—" },
  ];

  // Delegação: o DataTable não expõe foco por linha; a linha traz `data-row-key`.
  const idDaLinha = (alvo: EventTarget) =>
    (alvo as HTMLElement).closest?.("tr[data-row-key]")?.getAttribute("data-row-key") ?? null;

  return (
    <div onFocus={(e) => onDestacar?.(idDaLinha(e.target))} onBlur={() => onDestacar?.(null)}>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/sondagens/${r.id}`)}
        emptyMessage="Nenhuma sondagem neste filtro."
        testId="sondagem-data-table"
      />
    </div>
  );
}
