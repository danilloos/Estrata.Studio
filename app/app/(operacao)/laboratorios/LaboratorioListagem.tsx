/**
 * LaboratorioListagem — DataTable (T-72). Espelha EquipamentoListagem/EmpreiteiraListagem.
 */

import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { LaboratorioListRow } from "@/lib/laboratorio/schema";
import { LABORATORIO_TIPO_DONO_LABEL } from "@/lib/laboratorio/schema";

import { formatCnpj } from "@/lib/domain/format";
export interface LaboratorioListagemProps {
  rows: readonly LaboratorioListRow[];
}


export function LaboratorioListagem({ rows }: LaboratorioListagemProps) {
  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhum laboratório cadastrado
        </p>
        <p className="text-app-label text-lichen">
          Clique em "Novo laboratório" para cadastrar.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-paper border border-subtle rounded-lg overflow-x-auto">
      <table className="w-full min-w-[560px] text-app-body" data-testid="laboratorio-listagem-table">
        <thead className="bg-parchment/50 border-b border-subtle">
          <tr>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Nome</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">CNPJ</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Dono</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Local</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-parchment/30" data-testid={`laboratorio-row-${r.id}`}>
              <td className="px-4 py-3">
                <Link href={`/laboratorios/${r.id}`} className="text-forest-ink hover:underline font-semibold">
                  {r.nome}
                </Link>
                {!r.ativo && <span className="ml-2 text-app-label text-lichen">(inativo)</span>}
              </td>
              <td className="px-4 py-3 font-mono text-forest-ink">
                {r.cnpj ? formatCnpj(r.cnpj) : "—"}
              </td>
              <td className="px-4 py-3">
                <StatusBadge
                  status={r.tipo_dono === "concessionaria" ? "valido" : "atencao"}
                  label={LABORATORIO_TIPO_DONO_LABEL[r.tipo_dono]}
                />
              </td>
              <td className="px-4 py-3 text-forest-ink">
                {r.municipio ? `${r.municipio}${r.uf ? "/" + r.uf : ""}` : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
