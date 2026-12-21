"use client";

import type { ObraDeArteLinha } from "@/lib/cadastro/obras/schema";
import { TIPO_OBRA_ARTE_ROTULO, type TipoObraArte } from "@/lib/cadastro/status";
import { divergenciaExtensao } from "@/lib/domain/cadastro/obras_divergencia";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";

const metros = (v: number) => `${formatDecimalAte(v, 2)} m`;

function Aviso({ obra }: { obra: ObraDeArteLinha }) {
  const d = divergenciaExtensao(obra);
  if (!d) return <span className="text-lichen">Sem extensão no inventário</span>;
  return d.diverge ? (
    <StatusBadge status="atencao" label={`⚠ Divergência de ${formatDecimalAte(d.diferencaM, 2)} m`} />
  ) : (
    <StatusBadge status="conforme" label="✓ Confere" />
  );
}

const COLUNAS: DataTableColumn<ObraDeArteLinha>[] = [
  { key: "rodovia", header: "Rodovia", accessor: (o) => <span className="font-mono">{o.rodovia}</span> },
  { key: "uf", header: "UF", accessor: (o) => o.uf },
  { key: "tipo", header: "Tipo", accessor: (o) => TIPO_OBRA_ARTE_ROTULO[o.tipo as TipoObraArte] ?? o.tipo },
  { key: "nome", header: "Nome", accessor: (o) => o.nome ?? "—" },
  { key: "kmIni", header: "Km inicial", align: "right", accessor: (o) => formatDecimal(o.kmInicial, 3) },
  { key: "kmFim", header: "Km final", align: "right", accessor: (o) => formatDecimal(o.kmFinal, 3) },
  { key: "ext", header: "Extensão do inventário", align: "right", accessor: (o) => (o.extensaoM == null ? "—" : metros(o.extensaoM)) },
  {
    key: "comp",
    header: "Comprimento entre os km",
    align: "right",
    accessor: (o) => metros(divergenciaExtensao({ ...o, extensaoM: o.extensaoM ?? 0 })!.comprimentoM),
  },
  { key: "aviso", header: "Aviso", render: (o) => <Aviso obra={o} /> },
];

/**
 * Lista só de leitura das obras de arte. A extensão do inventário (`extensao_m`) é comparada com o comprimento entre os
 * km; diferença maior que 10 m ou 10 % vira aviso, em texto e com a cor do tom de atenção.
 */
export function ObrasDeArteTabela({ obras }: { obras: ObraDeArteLinha[] }) {
  return (
    <>
      {/* Abaixo de md cada obra é um cartão (sem rolagem lateral); de md para cima fica a tabela. */}
      <div className="hidden md:block" data-testid="tabela-obras-de-arte">
        <DataTable columns={COLUNAS} rows={obras} rowKey={(o) => o.id} testId="lista-obras-de-arte" />
      </div>
      <ul className="space-y-2 md:hidden" data-testid="cartoes-obras-de-arte">
        {obras.map((o) => (
          <li key={o.id} className="rounded-card bg-paper p-3 data-border text-app-body text-forest-ink">
            <p className="font-mono text-app-label text-lichen">
              {o.rodovia} · {o.uf}
            </p>
            <p className="text-app-card font-semibold">
              {TIPO_OBRA_ARTE_ROTULO[o.tipo as TipoObraArte] ?? o.tipo} · {o.nome ?? "Sem nome"}
            </p>
            <p>
              km {formatDecimal(o.kmInicial, 3)} a {formatDecimal(o.kmFinal, 3)} · {o.extensaoM == null ? "—" : metros(o.extensaoM)}
            </p>
            <p className="mt-1">
              <Aviso obra={o} />
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
