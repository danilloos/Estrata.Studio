/**
 * UsinaListagem — DataTable de usinas (T-BrasilAPI + T-98 item 3).
 * Espelha FornecedorListagem. Usina é obra-scoped. Badges de saldo
 * (ligante t · RAP m³) vêm de `listUsinasEstoque` — mesmas cores das
 * camadas do MapasConsolidado (teal ligante, olive RAP).
 */

import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { formatCnpj, formatDecimal } from "@/lib/domain/format";
import type { UsinaListRow } from "@/lib/usina/schema";
import { DefinirCodigoUsina } from "./DefinirCodigoUsina";
import type { MapaUsinaEstoque } from "@/lib/mapas/schema";

export interface UsinaListagemProps {
  rows: readonly UsinaListRow[];
  estoques: readonly MapaUsinaEstoque[];
  /** `podeGerirUsina` (lib/auth): mostra "Definir código" nas usinas sem código. */
  podeGerir?: boolean;
}


function SaldoBadge({
  valor,
  unidade,
  cor,
  label,
}: {
  valor: number;
  unidade: "t" | "m³";
  cor: string;
  label: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-subtle text-app-label ${
        valor < 0 ? "text-status-block-text font-semibold" : "text-forest-ink"
      }`}
      title={label}
    >
      <span
        className="inline-block w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: cor }}
        aria-hidden="true"
      />
      {formatDecimal(valor, 1)} {unidade}
    </span>
  );
}

export function UsinaListagem({ rows, estoques, podeGerir = false }: UsinaListagemProps) {
  const estoquePorUsina = new Map(estoques.map((e) => [e.usinaId, e]));
  if (rows.length === 0) {
    return (
      <div className="bg-paper border border-subtle rounded-lg p-8 text-center">
        <p className="font-sans font-semibold text-forest-ink text-sm mb-1">
          Nenhuma usina cadastrada nesta obra
        </p>
        <p className="text-app-label text-lichen">
          Clique em "Nova usina" para cadastrar com lookup automático de CNPJ.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-paper border border-subtle rounded-lg overflow-hidden">
      <table className="w-full text-app-body" data-testid="usina-listagem-table">
        <thead className="bg-parchment/50 border-b border-subtle">
          <tr>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Nome</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Código</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Estoques</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">CNPJ</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Situação</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide">Município / UF</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-parchment/30" data-testid={`usina-row-${r.id}`}>
              <td className="px-4 py-3">
                <Link href={`/usinas/${r.id}`} className="text-forest-ink hover:underline font-semibold">
                  {r.nome}
                </Link>
                {r.razao_social && r.razao_social !== r.nome && (
                  <p className="text-app-label text-lichen">{r.razao_social}</p>
                )}
              </td>
              <td className="px-4 py-3" data-testid={`usina-codigo-${r.id}`}>
                <span className="font-mono text-forest-ink">{r.codigo ?? "—"}</span>
                {podeGerir && !r.codigo && <DefinirCodigoUsina usinaId={r.id} nome={r.nome} />}
              </td>
              <td className="px-4 py-3" data-testid={`usina-estoque-${r.id}`}>
                <div className="flex flex-col items-start gap-1">
                  <SaldoBadge
                    valor={estoquePorUsina.get(r.id)?.saldoLiganteT ?? 0}
                    unidade="t"
                    cor={CHART_COLORS.chartTeal}
                    label="Saldo de ligante"
                  />
                  <SaldoBadge
                    valor={estoquePorUsina.get(r.id)?.saldoRapM3 ?? 0}
                    unidade="m³"
                    cor={CHART_COLORS.chartOlive}
                    label="Saldo de RAP"
                  />
                </div>
              </td>
              <td className="px-4 py-3 font-mono text-forest-ink">
                {r.cnpj ? formatCnpj(r.cnpj) : "—"}
              </td>
              <td className="px-4 py-3">
                {r.situacao_cadastral ? (
                  <StatusBadge status={r.situacao_cadastral.toUpperCase() === "ATIVA" ? "valido" : "atencao"} />
                ) : (
                  <span className="text-lichen">—</span>
                )}
              </td>
              <td className="px-4 py-3 text-forest-ink">
                {r.municipio || r.uf ? `${r.municipio ?? "—"}${r.uf ? "/" + r.uf : ""}` : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
