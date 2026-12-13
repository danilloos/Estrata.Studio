/**
 * FornecedorListagem — DataTable de fornecedores (T-BrasilAPI).
 *
 * Server Component — recebe os rows já buscados pela page.
 * Mostra: nome, CNPJ formatado, situação badge, município/UF, ativo.
 */

import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { FornecedorListRow } from "@/lib/fornecedor/schema";

import { formatCnpj } from "@/lib/domain/format";
export interface FornecedorListagemProps {
  rows: readonly FornecedorListRow[];
}

/** Formata CNPJ em pt-BR (14 dígitos → XX.XXX.XXX/XXXX-XX). */

export function FornecedorListagem({ rows }: FornecedorListagemProps) {
  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhum fornecedor cadastrado
        </p>
        <p className="text-app-label text-lichen">
          Clique em "Novo fornecedor" para cadastrar com lookup automático de
          CNPJ na Receita Federal.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-paper border border-subtle rounded-lg overflow-hidden">
      <table className="w-full text-app-body" data-testid="fornecedor-listagem-table">
        <thead className="bg-parchment/50 border-b border-subtle">
          <tr>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">
              Nome
            </th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">
              CNPJ
            </th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">
              Situação
            </th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">
              Município / UF
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-parchment/30" data-testid={`fornecedor-row-${r.id}`}>
              <td className="px-4 py-3">
                <Link
                  href={`/fornecedores/${r.id}`}
                  className="text-forest-ink hover:underline font-semibold"
                >
                  {r.nome}
                </Link>
                {r.razao_social && r.razao_social !== r.nome && (
                  <p className="text-app-label text-lichen">{r.razao_social}</p>
                )}
              </td>
              <td className="px-4 py-3 font-mono text-forest-ink">
                {r.cnpj ? formatCnpj(r.cnpj) : "—"}
              </td>
              <td className="px-4 py-3">
                {r.situacao_cadastral ? (
                  <StatusBadge
                    status={
                      r.situacao_cadastral.toUpperCase() === "ATIVA"
                        ? "valido"
                        : "atencao"
                    }
                  />
                ) : (
                  <span className="text-lichen">—</span>
                )}
              </td>
              <td className="px-4 py-3 text-forest-ink">
                {r.municipio || r.uf
                  ? `${r.municipio ?? "—"}${r.uf ? "/" + r.uf : ""}`
                  : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
