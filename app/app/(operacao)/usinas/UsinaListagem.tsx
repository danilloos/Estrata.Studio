/**
 * UsinaListagem — DataTable de usinas (T-BrasilAPI + T-98 item 3).
 * Espelha FornecedorListagem. Usina é obra-scoped. A coluna Estoques vem de
 * `listUsinasEstoque`: pior situação das contas de ligante e saldo de RAP (t).
 */

import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { formatCnpj, formatDecimal } from "@/lib/domain/format";
import { ROTULO_LIGANTE_USINA, STATUS_CONTA, type LiganteUsina } from "@/lib/ligante_conta/status";
import type { UsinaListRow } from "@/lib/usina/schema";
import { DefinirCodigoUsina } from "./DefinirCodigoUsina";
import type { MapaUsinaEstoque } from "@/lib/mapas/schema";

export interface UsinaListagemProps {
  rows: readonly UsinaListRow[];
  estoques: readonly MapaUsinaEstoque[];
  /** `podeGerirUsina` (lib/auth): mostra "Definir código" nas usinas sem código. */
  podeGerir?: boolean;
}

function LiganteDaUsina({ situacao }: { situacao: LiganteUsina }) {
  const rotulo = `Ligante: ${ROTULO_LIGANTE_USINA[situacao]}`;
  if (situacao === "sem_conta" || situacao === "indisponivel") return <span className="text-app-label text-lichen">{rotulo}</span>;
  return <StatusBadge status={STATUS_CONTA[situacao]} label={rotulo} />;
}

function SaldoRap({ valor, estimado }: { valor: number; estimado: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-subtle text-app-label ${
        valor < 0 ? "text-status-block-text font-semibold" : "text-forest-ink"
      }`}
      title={estimado ? "Saldo de RAP. Parte do volume usa a densidade da literatura." : "Saldo de RAP"}
    >
      <span
        className="inline-block w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: CHART_COLORS.chartOlive }}
        aria-hidden="true"
      />
      RAP: {formatDecimal(valor, 1)} t{estimado && " (estimado)"}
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
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">Nome</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">Código</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">Estoques</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">CNPJ</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">Situação</th>
            <th className="text-left px-4 py-3 font-sans font-semibold text-lichen text-[13px]">Município / UF</th>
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
                  <LiganteDaUsina situacao={estoquePorUsina.get(r.id)?.ligante ?? "indisponivel"} />
                  <SaldoRap valor={estoquePorUsina.get(r.id)?.saldoRapT ?? 0} estimado={estoquePorUsina.get(r.id)?.saldoRapEstimado ?? false} />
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
