/**
 * EquipamentoListagem — DataTable (T-69). Espelha EmpreiteiraListagem.
 */

import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { EquipamentoListRow } from "@/lib/equipamento/schema";
import {
  computeCalibracaoStatus,
  calibracaoToBadgeStatus,
  CALIBRACAO_STATUS_LABEL,
} from "@/lib/equipamento/status";
import { formatDate } from "@/lib/domain/format";

export interface EquipamentoListagemProps {
  rows: readonly EquipamentoListRow[];
}

export function EquipamentoListagem({ rows }: EquipamentoListagemProps) {
  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhum equipamento cadastrado
        </p>
        <p className="text-app-label text-lichen">
          Clique em "Novo equipamento" para cadastrar.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-paper border border-subtle rounded-lg overflow-x-auto">
      <table className="w-full min-w-[560px] text-app-body" data-testid="equipamento-listagem-table">
        <thead className="bg-parchment/50 border-b border-subtle">
          <tr>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Código</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Descrição</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Marca</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Calibração</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle">
          {rows.map((r) => {
            const status = computeCalibracaoStatus(r.data_validade);
            return (
              <tr key={r.id} className="hover:bg-parchment/30" data-testid={`equipamento-row-${r.id}`}>
                <td className="px-4 py-3 font-mono text-forest-ink">
                  <Link href={`/equipamentos/${r.id}`} className="text-forest-ink hover:underline font-semibold">
                    {r.codigo}
                  </Link>
                </td>
                <td className="px-4 py-3 text-forest-ink">
                  {r.descricao}
                  {!r.ativo && (
                    <span className="ml-2 text-app-label text-lichen">(inativo)</span>
                  )}
                </td>
                <td className="px-4 py-3 text-forest-ink">{r.marca ?? "—"}</td>
                <td className="px-4 py-3">
                  <StatusBadge
                    status={calibracaoToBadgeStatus(status)}
                    label={CALIBRACAO_STATUS_LABEL[status]}
                  />
                  {r.data_validade && (
                    <span className="ml-2 text-app-label text-lichen">
                      até {formatDate(r.data_validade)}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
