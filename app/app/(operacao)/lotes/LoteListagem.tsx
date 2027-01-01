"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TipBasic } from "@/components/ui/TipBasic";
import { Pagination } from "@/components/ui/Pagination";
import { formatDate, formatDecimalVariavel, formatPercentVariavel } from "@/lib/domain/format";
import { LISTAGEM_PAGE_SIZE } from "@/lib/domain/pagination";
import { usePatchSearchParams } from "@/lib/hooks/usePatchSearchParams";
import { LOTE_CICLO_LABEL } from "@/lib/lote/status";
import { SituacaoLaboratorioBadge } from "./[id]/SituacaoLaboratorio";
import type { SituacaoLaboratorio as SituacaoLab } from "@/lib/domain/usinagem/media_lote";
import {
  LOTE_FILTER_OPTIONS,
  toBadgeStatus,
  type LoteFilterValue,
  type LoteListRow,
} from "@/lib/lote/schema";
import type { MassaDoLote } from "@/lib/lote/escopo";

/**
 * LoteListagem (T-15)
 *
 * DataTable com filtro de status (SegmentedControl) e linhas clicáveis.
 * Click na linha navega para `/lotes/[id]` (T-16 — detalhe).
 *
 * Colunas (spec Tela 6):
 *   Lote | Data | Dosagem | Teor proj. | Teor afer. | %RAP | Produzida | Aplicada | Status
 *
 * - %RAP tem `TipBasic` explicando que é valor aferido em campo (massa de
 *   RAP na mistura), não projeto. Teor de projeto está na coluna Teor proj.
 * - Teor aferido pode ser null (lote recém-cadastrado, sem aferição). Mostra
 *   "—" cinza.
 * - Produzida é a massa usinada e Aplicada a que ficou na pista, sem a carga devolvida, as duas em toneladas (0263).
 *
 * T-64: filtro + paginação são query params (`?status=&page=`) — a página
 * server já entrega só a página/filtro pedidos (`lib/lote/queries.ts`).
 */
export interface LoteListagemProps {
  rows: LoteListRow[];
  page: number;
  total: number;
  filtro: LoteFilterValue;
  /**
   * Só o fiscal da usina (sem relatórios) recebe: id do lote → situação do laboratório (só a palavra).
   * Sem este mapa a lista não ganha a coluna.
   */
  situacoesLaboratorio?: Record<string, SituacaoLab>;
  /** id do lote → massa na obra; `null` quando a leitura falhou. */
  massas?: Record<string, MassaDoLote> | null;
}

export function LoteListagem({ rows, page, total, filtro, situacoesLaboratorio, massas }: LoteListagemProps) {
  const router = useRouter();
  const patchSearchParams = usePatchSearchParams();

  const columns: DataTableColumn<LoteListRow>[] = useMemo(
    () => [
      {
        key: "ticket",
        header: "Lote",
        accessor: (r) => r.codigo ?? r.ticket,
        width: "170px",
      },
      {
        key: "data_usinagem",
        header: "Data",
        accessor: (r) => formatDate(r.data_usinagem),
        width: "110px",
      },
      {
        key: "usina",
        header: "Usina",
        accessor: (r) => r.usina ?? "—",
        width: "150px",
      },
      {
        key: "dosagem",
        header: "Dosagem",
        accessor: (r) =>
          `${r.dosagem_numero} · ${r.tipo_ligante}`,
      },
      {
        key: "teor_ligante_alvo",
        header: "Teor proj.",
        accessor: (r) => formatPercentVariavel(r.teor_ligante_alvo),
        align: "right",
        width: "100px",
      },
      {
        key: "teor_ligante_aferido",
        header: "Teor afer.",
        accessor: (r) =>
          r.teor_ligante_aferido === null
            ? "—"
            : formatPercentVariavel(r.teor_ligante_aferido),
        align: "right",
        width: "100px",
        // Cell className seria ideal para "—" cinza, mas DataTable não
        // suporta por coluna — mantemos simples.
      },
      {
        key: "teor_rap_aferido",
        header: (
          <span className="inline-flex items-center gap-1">
            <TipBasic
              label="% RAP"
              text="Percentual de fresado reaproveitado (RAP) medido na mistura produzida. É o valor real do lote, não o alvo da dosagem. O limite máximo varia por tipo de camada."
            />
          </span>
        ),
        accessor: (r) =>
          r.teor_rap_aferido === null
            ? "—"
            : formatPercentVariavel(r.teor_rap_aferido),
        align: "right",
        width: "110px",
      },
      {
        key: "quantidade_usinada_t",
        header: "Produzida (t)",
        accessor: (r) => formatDecimalVariavel(r.quantidade_usinada_t),
        align: "right",
        width: "110px",
      },
      {
        key: "aplicada_t",
        header: "Aplicada (t)",
        accessor: (r) => (massas?.[r.id] ? formatDecimalVariavel(massas[r.id].aplicada) : "—"),
        align: "right",
        width: "110px",
      },
      {
        key: "status",
        header: "Status",
        width: "140px",
        render: (r) => <StatusBadge status={toBadgeStatus(r.status)} />,
      },
      {
        // T-250 fatia 3 (DECISÃO-73): aberto/fechado do lote novo, separado do status de qualidade.
        key: "ciclo",
        header: "Lote aberto?",
        width: "110px",
        render: (r) =>
          r.ciclo ? (
            <span
              className={
                r.ciclo === "fechado"
                  ? "rounded-full border border-subtle px-2 text-app-label text-lichen"
                  : "rounded-full border border-status-ok-dot px-2 text-app-label text-forest-ink"
              }
            >
              {LOTE_CICLO_LABEL[r.ciclo]}
            </span>
          ) : (
            <span className="text-lichen">—</span>
          ),
      },
      // Campo: só o fiscal da usina recebe o mapa; mesma palavra e mesmo componente do detalhe do lote.
      ...(situacoesLaboratorio
        ? [
            {
              key: "laboratorio",
              header: "Laboratório",
              width: "190px",
              render: (r: LoteListRow) => <SituacaoLaboratorioBadge situacao={situacoesLaboratorio[r.id] ?? "aguardando"} />,
            } satisfies DataTableColumn<LoteListRow>,
          ]
        : []),
    ],
    [situacoesLaboratorio, massas]
  );

  return (
    <div className="space-y-3" data-testid="lote-listagem">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-sans font-bold text-forest-ink text-base">
          Lotes usinados{" "}
          <span className="text-lichen font-semibold text-app-body ml-1">
            ({total} {total === 1 ? "registro" : "registros"})
          </span>
        </h2>
        <SegmentedControl
          options={LOTE_FILTER_OPTIONS.map((o) => ({
            value: o.value,
            label: o.label,
          }))}
          value={filtro}
          onChange={(v) =>
            patchSearchParams({ status: v === "todos" ? null : v, page: null })
          }
          ariaLabel="Filtrar por status"
        />
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/lotes/${r.id}`)}
        emptyMessage={
          filtro === "todos"
            ? "Nenhum lote cadastrado. Use o formulário acima."
            : `Nenhum lote com status "${labelFor(filtro)}".`
        }
        testId="lote-data-table"
      />

      {total > LISTAGEM_PAGE_SIZE && (
        <Pagination
          pagina={page}
          porPagina={LISTAGEM_PAGE_SIZE}
          total={total}
          onPaginaChange={(p) => patchSearchParams({ page: p === 1 ? null : String(p) })}
        />
      )}
    </div>
  );
}

// ---- helpers ----



function labelFor(v: LoteFilterValue): string {
  return LOTE_FILTER_OPTIONS.find((o) => o.value === v)?.label ?? v;
}
