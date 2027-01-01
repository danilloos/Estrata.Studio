"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { KpiCard } from "@/components/ui/KpiCard";
import {
  PENDENCIA_FILTER_OPTIONS,
  PENDENCIA_ORIGEM_LABEL,
  type PendenciaCounts,
  type PendenciaFilterValue,
  type PendenciaRow,
} from "@/lib/pendencia/schema";

/**
 * PendenciasListagem (T-24 / T-24.B / Tela 12)
 *
 * Visão consolidada de pendências — itens que exigem ação humana agora:
 * lote bloqueado, NF-e pendente de vínculo, pilha com contaminação, ensaio
 * reprovado ou para repetir, e (T-24.B) ensaio obrigatório faltante em lote.
 *
 * Estrutura (espelha `PaviCycle.dc.html:753-800`):
 *   1. 5 KpiCards (NF-e · Lote · Pilha · Ensaio · Ensaio faltante)
 *   2. SegmentedControl de filtro (6 opções — Todas + 5 origens)
 *   3. DataTable 4 colunas: Origem | Item | Motivo | Status
 *
 * Click na linha navega para a página de detalhe da fonte (`href`).
 *
 * **T-24.B entregue:** 5ª origem "amarração sistêmica Lote→Ensaio" — pendências
 * computadas on-the-fly via diff lotes × ensaios × catálogo. Sem persistência:
 * desaparece quando o ensaio vinculado é inserido.
 */
export interface PendenciasListagemProps {
  rows: PendenciaRow[];
  counts: PendenciaCounts;
}

export function PendenciasListagem({ rows, counts }: PendenciasListagemProps) {
  const router = useRouter();
  const podeEscrever = usePodeEscrever();
  const [filtro, setFiltro] = useState<PendenciaFilterValue>("todas");

  const filtered = useMemo(() => {
    if (filtro === "todas") return rows;
    return rows.filter((r) => r.origem_tipo === filtro);
  }, [rows, filtro]);

  const columns: DataTableColumn<PendenciaRow>[] = useMemo(
    () => [
      {
        key: "origem",
        header: "Origem",
        accessor: (r) => PENDENCIA_ORIGEM_LABEL[r.origem_tipo],
        width: "110px",
      },
      {
        key: "titulo",
        header: "Item",
        accessor: (r) => r.titulo,
      },
      {
        key: "motivo",
        header: "Motivo",
        accessor: (r) => r.motivo,
      },
      {
        key: "status",
        header: "Status",
        width: "140px",
        render: (r) => <StatusBadge status={r.badge_status} />,
      },
      ...(podeEscrever ? [{
        key: "delegar",
        header: "",
        width: "110px",
        render: (r) => (
          <button
            type="button"
            data-testid={`btn-delegar-${r.origem_tipo}-${r.id}`}
            onClick={(e) => {
              // Impedir o onRowClick da linha — o alvo do clique é o CTA.
              e.stopPropagation();
              // Rework 0043: delegação abre o modal de criação pré-preenchido
              // sobre o kanban (a rota /nova foi removida).
              const params = new URLSearchParams({
                modal: "1",
                origem_tipo: r.origem_tipo,
                origem_id: r.id,
                origem_href: r.href,
                origem_titulo: r.titulo,
                origem_motivo: r.motivo,
              });
              router.push(`/minhas-tarefas?${params.toString()}`);
            }}
            className="min-h-[44px] px-3 py-1.5 rounded-sm border border-subtle text-caption font-semibold text-forest-ink hover:bg-parchment transition-colors whitespace-nowrap"
          >
            Delegar
          </button>
        ),
      } satisfies DataTableColumn<PendenciaRow>] : []),
    ],
    [router, podeEscrever]
  );

  return (
    <div className="space-y-4" data-testid="pendencias-listagem">
      {/* KPI grid — 6 cards responsive (grid-cols-2 lg:grid-cols-6).
          KpiCard expõe `data-label={label}` para selectors de teste. */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <KpiCard label="NF-e pendentes" value={counts.nfe} />
        <KpiCard label="Lotes em atenção" value={counts.lote} />
        <KpiCard label="Pilhas contaminadas" value={counts.pilha} />
        <KpiCard label="Ensaios reprovados" value={counts.ensaio} />
        <KpiCard label="Ensaios faltantes" value={counts.amarracao} />
        <KpiCard label="Amostragem PCT" value={counts.amostragem} />
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-sans font-bold text-forest-ink text-base">
          Pendências{" "}
          <span className="text-lichen font-semibold text-body-sm ml-1">
            ({filtered.length}{" "}
            {filtered.length === 1 ? "registro" : "registros"})
          </span>
        </h2>
        <SegmentedControl
          options={PENDENCIA_FILTER_OPTIONS.map((o) => ({
            value: o.value,
            label: o.label,
          }))}
          value={filtro}
          onChange={(v) => setFiltro(v)}
          ariaLabel="Filtrar por origem"
        />
      </div>

      <DataTable
        columns={columns}
        rows={filtered}
        rowKey={(r) => `${r.origem_tipo}:${r.id}`}
        onRowClick={(r) => router.push(r.href)}
        emptyMessage={
          filtro === "todas"
            ? "Nenhuma pendência no momento."
            : `Nenhuma pendência com origem "${labelFor(filtro)}".`
        }
        testId="pendencias-data-table"
      />
    </div>
  );
}

// ---- helpers ----

function labelFor(v: PendenciaFilterValue): string {
  return PENDENCIA_FILTER_OPTIONS.find((o) => o.value === v)?.label ?? v;
}
