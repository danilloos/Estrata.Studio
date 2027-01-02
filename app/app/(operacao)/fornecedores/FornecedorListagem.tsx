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
import { HomologarFornecedor } from "./HomologarFornecedor";
export interface FornecedorListagemProps {
  rows: readonly FornecedorListRow[];
  /** `podeAdministrarCliente(await autorizar())`: só o administrador do cliente homologa (0275). */
  podeAdministrar: boolean;
}

/** Formata CNPJ em pt-BR (14 dígitos → XX.XXX.XXX/XXXX-XX). */

export function FornecedorListagem({ rows, podeAdministrar }: FornecedorListagemProps) {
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
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">
              Nome
            </th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">
              CNPJ
            </th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">
              Situação
            </th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">
              Município / UF
            </th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">
              Homologado para ligante
            </th>
            {podeAdministrar && (
              <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">
                <span className="sr-only">Homologação</span>
              </th>
            )}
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
              <td className="px-4 py-3 text-forest-ink" data-testid="fornecedor-homologado">
                {r.homologado_ligante ? "Sim" : "Não"}
              </td>
              {podeAdministrar && (
                <td className="px-4 py-3">
                  <HomologarFornecedor id={r.id} nome={r.nome} homologado={r.homologado_ligante} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
