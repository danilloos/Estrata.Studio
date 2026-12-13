/**
 * DimensionamentoListagem — DataTable (T-68). Espelha EquipamentoListagem.
 */

import Link from "next/link";
import type { PavimentoDimensionamentoListRow } from "@/lib/pavimento/schema";
import { TRECHO_PISTA_LABEL, TRECHO_FAIXA_LABEL } from "@/lib/trecho/status";
import { formatDate } from "@/lib/domain/format";

export interface DimensionamentoListagemProps {
  rows: readonly PavimentoDimensionamentoListRow[];
}

export function DimensionamentoListagem({ rows }: DimensionamentoListagemProps) {
  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhum dimensionamento cadastrado
        </p>
        <p className="text-app-label text-lichen">
          Clique em "Novo dimensionamento" para registrar o resultado de um projeto estrutural.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-paper border border-subtle rounded-lg overflow-x-auto">
      <table className="w-full min-w-[720px] text-app-body" data-testid="dimensionamento-listagem-table">
        <thead className="bg-parchment/50 border-b border-subtle">
          <tr>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Segmento</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Pista / Faixa</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Número N</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Referência</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Camadas</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Cadastrado em</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-parchment/30" data-testid={`dimensionamento-row-${r.id}`}>
              <td className="px-4 py-3 font-mono text-forest-ink">
                <Link href={`/dimensionamento/${r.id}`} className="text-forest-ink hover:underline font-semibold">
                  {r.rodovia} · KM {r.km_inicial}–{r.km_final}
                </Link>
                {!r.ativo && <span className="ml-2 text-app-label text-lichen">(inativo)</span>}
              </td>
              <td className="px-4 py-3 text-forest-ink">
                {TRECHO_PISTA_LABEL[r.pista]} · {TRECHO_FAIXA_LABEL[r.faixa]}
              </td>
              <td className="px-4 py-3 text-forest-ink font-mono">{r.numero_n.toLocaleString("pt-BR")}</td>
              <td className="px-4 py-3 text-forest-ink">{r.numero_referencia}</td>
              <td className="px-4 py-3 text-forest-ink">{r.camadas_count}</td>
              <td className="px-4 py-3 text-forest-ink">{formatDate(r.criado_em)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
