import type { RelatorioCapMensalRow } from "@/lib/bi/schema";

/**
 * RelatorioCapTable (T-109) — PDF ENG PAV §1.6 "relatórios: CAP recebido ×
 * consumido × medido, por período/fornecedor".
 *
 * Server component puro (sem interatividade) — recebe as rows já agregadas
 * (`lib/bi/queries.ts:getRelatorioCapMensal`). Fornecedor só quebra o
 * recebido (é onde o dado existe de fato — `nota_fiscal.fornecedor_id`;
 * consumido/medido vêm do lote, que não carrega fornecedor).
 *
 * "—" no medido distingue "sem aferição no mês" de "aferição zero" — mesmo
 * padrão anti-falso-positivo do T-106/T-108.
 */

const TON_FORMATTER = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export interface RelatorioCapTableProps {
  /** Série mensal (ordem cronológica) — típico: 12 rows de getRelatorioCapMensal. */
  rows: RelatorioCapMensalRow[];
}

export function RelatorioCapTable({ rows }: RelatorioCapTableProps) {
  const semDados = rows.every((r) => r.recebidoTotalT === 0 && r.consumidoT === 0);

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="bi-relatorio-cap-section"
    >
      <div className="mb-4">
        <h2 className="font-sans font-bold text-forest-ink text-sm">
          CAP recebido × consumido × medido (12 meses)
        </h2>
        <p className="text-app-body text-lichen mt-0.5">
          Recebido por fornecedor (NF-e) · consumido teórico (dosagem) · medido (aferição de campo)
        </p>
        <p className="text-app-body text-lichen mt-0.5 max-w-prose">
          O recebido soma as notas fiscais desta obra. A conta de ligante da usina soma as chegadas confirmadas, por isso os
          números podem ser diferentes.
        </p>
      </div>

      {semDados ? <EmptyState /> : <TableBody rows={rows} />}
    </section>
  );
}

// ----------------------------------------------------------------------------

function TableBody({ rows }: { rows: RelatorioCapMensalRow[] }) {
  return (
    <div className="overflow-x-auto" data-testid="bi-relatorio-cap-body">
      <table className="w-full text-app-body">
        <thead>
          <tr className="text-left text-lichen border-b border-subtle">
            <th className="py-2 pr-3 font-medium">Mês</th>
            <th className="py-2 pr-3 font-medium">Recebido (t)</th>
            <th className="py-2 pr-3 font-medium">Consumido teórico (t)</th>
            <th className="py-2 pr-3 font-medium">Medido (t)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.mes} className="border-b border-subtle last:border-0" data-testid={`bi-relatorio-cap-row-${r.mes}`}>
              <td className="py-2 pr-3 text-forest-ink font-medium">{r.mesLabel}</td>
              <td className="py-2 pr-3">
                <div className="text-forest-ink">{TON_FORMATTER.format(r.recebidoTotalT)} t</div>
                {r.recebidoPorFornecedor.length > 0 && (
                  <ul className="text-lichen text-xs mt-0.5 space-y-0.5">
                    {r.recebidoPorFornecedor.map((f) => (
                      <li key={f.fornecedorNome}>
                        {f.fornecedorNome}: {TON_FORMATTER.format(f.quantidadeT)} t
                      </li>
                    ))}
                  </ul>
                )}
              </td>
              <td className="py-2 pr-3 text-forest-ink">{TON_FORMATTER.format(r.consumidoT)} t</td>
              <td className="py-2 pr-3 text-forest-ink">
                {r.medidoT === null ? "—" : `${TON_FORMATTER.format(r.medidoT)} t`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EmptyState() {
  return (
    <div
      className="text-center py-8 text-app-body text-lichen"
      data-testid="bi-relatorio-cap-empty"
    >
      <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
        Sem NF-e nem lote usinado no período
      </div>
      <p>Nenhuma entrada de CAP nem lote registrado nos últimos 12 meses nesta obra.</p>
    </div>
  );
}
