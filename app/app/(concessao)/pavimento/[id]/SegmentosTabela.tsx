"use client";

import { useRouter } from "next/navigation";
import { DataTable } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { Situacao } from "@/lib/pavimento/monitoracao/schema";
import { SITUACAO_BADGE } from "../rotulos";

/** Um segmento lido, já formatado pela página. */
export interface LinhaSegmento {
  id: string;
  /** "km 29,113 PER / 29,011 SNV" */
  km: string;
  /** O km veio escrito na planilha, não da coordenada. */
  kmEscrito: boolean;
  pista: string;
  /** Valor lido; `null` quando o segmento ficou sem leitura. */
  valor: string | null;
  /** Limite contratual vigente; `null` quando não há. */
  limite: string | null;
  fonte: string | null;
  situacao: Situacao;
  /** Passou do limite de alerta (que só informa). */
  alerta: boolean;
  observacao: string | null;
}

/** A página do servidor entrega só a fatia; `hrefBase` é o endereço do trecho, sem `pagina`. */
export interface PaginaSegmentos {
  total: number;
  pagina: number;
  porPagina: number;
  hrefBase: string;
}

export function SegmentosTabela({ linhas, paginacao }: { linhas: LinhaSegmento[]; paginacao: PaginaSegmentos }) {
  const router = useRouter();
  return (
    <div className="space-y-3">
      <p className="text-app-body text-lichen">
        {paginacao.total} {paginacao.total === 1 ? "segmento" : "segmentos"} neste trecho
      </p>
      <Tabela linhas={linhas} />
      {paginacao.total > paginacao.porPagina && (
        <Pagination
          pagina={paginacao.pagina}
          porPagina={paginacao.porPagina}
          total={paginacao.total}
          onPaginaChange={(n) => router.push(`${paginacao.hrefBase}&pagina=${n}#segmentos`)}
        />
      )}
    </div>
  );
}

function Tabela({ linhas }: { linhas: LinhaSegmento[] }) {
  return (
    <DataTable<LinhaSegmento>
      ariaLabel="Segmentos do trecho escolhido"
      testId="pavimento-segmentos"
      rows={linhas}
      rowKey={(l) => l.id}
      emptyMessage="Nenhum segmento neste trecho."
      columns={[
        {
          key: "km",
          header: "Km (PER / SNV)",
          render: (l) => (
            <>
              <span>{l.km}</span>
              {l.kmEscrito && <span className="block text-app-label text-lichen">km escrito na planilha</span>}
            </>
          ),
        },
        { key: "pista", header: "Pista", accessor: (l) => l.pista },
        { key: "valor", header: "Valor", align: "right", accessor: (l) => l.valor ?? "—" },
        {
          key: "limite",
          header: "Limite e fonte",
          render: (l) =>
            l.limite === null ? (
              <span className="text-lichen">Sem limite contratual</span>
            ) : (
              <>
                <span>{l.limite}</span>
                {l.fonte && <span className="block text-app-label text-lichen">{l.fonte}</span>}
              </>
            ),
        },
        {
          key: "situacao",
          header: "Situação",
          render: (l) => (
            <>
              <StatusBadge status={SITUACAO_BADGE[l.situacao].status} label={SITUACAO_BADGE[l.situacao].label} />
              {l.alerta && <span className="block text-app-label text-status-warn-text">Passou do limite de alerta</span>}
            </>
          ),
        },
        { key: "obs", header: "Observação da planilha", render: (l) => <span className="text-app-cell">{l.observacao ?? ""}</span> },
      ]}
    />
  );
}
