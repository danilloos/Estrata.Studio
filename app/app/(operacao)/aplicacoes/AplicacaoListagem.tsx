"use client";

import { useMemo } from "react";
import Link from "next/link";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  aplicacaoToBadgeStatus,
  type AplicacaoListRow,
} from "@/lib/trecho/aplicacao/schema";
import {
  MOTIVO_APLICACAO_LABEL,
  TRECHO_SENTIDO_LABEL,
  TRECHO_PISTA_LABEL,
} from "@/lib/trecho/schema";
import { rotuloFaixa } from "@/lib/trecho/status";
import {
  formatArea,
  formatEspessura,
  formatKmRange,
  formatMassa,
  formatData,
} from "@/lib/trecho/format";

/**
 * AplicacaoListagem (T-28)
 *
 * DataTable com colunas:
 *   Data | Rodovia | KM | Local | Motivo | Espessura | Área | Massa | Período | Lote | Usina
 *
 * - "Local" combina sentido + pista + faixa em uma linha compacta.
 * - Motivo usa StatusBadge (3 cores semânticas).
 * - Lote/Usina podem ser null → "—" cinza.
 *
 * Sem filtro client-side (a Toolbar server-side já filtra via URL).
 *
 * Pattern: lotes/LoteListagem.tsx (T-15).
 */
export interface AplicacaoListagemProps {
  rows: AplicacaoListRow[];
}

export function AplicacaoListagem({ rows }: AplicacaoListagemProps) {
  const columns: DataTableColumn<AplicacaoListRow>[] = useMemo(
    () => [
      {
        key: "data_aplicacao",
        header: "Data",
        accessor: (r) => formatData(r.data_aplicacao),
        width: "110px",
      },
      {
        key: "rodovia",
        header: "Rodovia",
        accessor: (r) => r.rodovia,
        width: "100px",
      },
      {
        key: "km",
        header: "KM",
        accessor: (r) => formatKmRange(r.km_inicial, r.km_final),
      },
      {
        key: "local",
        header: "Local",
        accessor: (r) =>
          `${TRECHO_SENTIDO_LABEL[r.sentido]} · ${TRECHO_PISTA_LABEL[r.pista]} · ${
            rotuloFaixa(r.faixa)
          }`,
      },
      {
        key: "motivo",
        header: "Motivo",
        width: "170px",
        render: (r) => (
          // T-250 6d: aplicação aberta pela descarga (sem área) ainda não tem medida: "Em aberto", não o tom do motivo.
          r.area_m2 === null ? (
            <StatusBadge status="em-execucao" label="Em aberto" />
          ) : (
            // O tom vem do motivo; o texto é o nome do motivo (o padrão do tom dizia "Reprovado").
            <StatusBadge
              status={aplicacaoToBadgeStatus(r.motivo_aplicacao)}
              label={MOTIVO_APLICACAO_LABEL[r.motivo_aplicacao]}
            />
          )
        ),
      },
      {
        key: "espessura_mm",
        header: "Espessura",
        accessor: (r) => formatEspessura(r.espessura_mm),
        align: "right",
        width: "100px",
      },
      {
        key: "area_m2",
        header: "Área",
        accessor: (r) => formatArea(r.area_m2),
        align: "right",
        width: "120px",
      },
      {
        key: "quantidade_t",
        header: "Massa",
        accessor: (r) => formatMassa(r.quantidade_t),
        align: "right",
        width: "110px",
      },
      {
        // T-272 F8: período de medição ligado; sem período a aplicação não fica travada.
        key: "periodo",
        header: "Período",
        width: "140px",
        render: (r) =>
          r.periodo ? (
            `${r.periodo.mes_referencia.slice(5, 7)}/${r.periodo.mes_referencia.slice(0, 4)} · nº ${r.periodo.numero}`
          ) : (
            <StatusBadge status="rascunho" label="sem período" />
          ),
      },
      {
        key: "lote",
        header: "Lote",
        accessor: (r) => r.lote_ticket ?? "—",
        width: "120px",
      },
      {
        key: "usina",
        header: "Usina",
        accessor: (r) => r.usina_nome ?? "—",
        width: "140px",
      },
      {
        key: "detalhe",
        header: "",
        width: "90px",
        // T-66: link p/ detalhe (fotos de campo). Sem onRowClick na DataTable
        // (linhas só de leitura aqui) — CTA explícito por linha.
        render: (r) => (
          <Link
            href={`/aplicacoes/${r.id}`}
            className="text-app-label font-semibold text-accent-700 underline whitespace-nowrap"
            data-testid={`link-aplicacao-${r.id}`}
          >
            Detalhe/fotos
          </Link>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-3" data-testid="aplicacao-listagem">
      <h2 className="font-sans font-bold text-forest-ink text-base">
        Aplicações{" "}
        <span className="text-lichen font-semibold text-app-body ml-1">
          ({rows.length} {rows.length === 1 ? "registro" : "registros"})
        </span>
      </h2>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        emptyMessage="Nenhuma aplicação cadastrada. Use o formulário acima."
      />
    </div>
  );
}
