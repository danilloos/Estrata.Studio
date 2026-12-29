import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RelatorioCapTable } from "../RelatorioCapTable";
import type { RelatorioCapMensalRow } from "@/lib/bi/schema";

/**
 * T-109 — RelatorioCapTable: apresentação pura, sem lógica de agregação
 * (isso é testado em lib/bi/__tests__/schema.test.ts).
 */

function buildRow(overrides: Partial<RelatorioCapMensalRow> = {}): RelatorioCapMensalRow {
  return {
    mes: "2026-09",
    mesLabel: "set/26",
    recebidoTotalT: 0,
    recebidoPorFornecedor: [],
    consumidoT: 0,
    medidoT: null,
    ...overrides,
  };
}

describe("RelatorioCapTable", () => {
  it("mostra empty state quando nenhum mês tem recebido ou consumido", () => {
    render(<RelatorioCapTable rows={[buildRow()]} />);
    expect(screen.getByTestId("bi-relatorio-cap-empty")).toBeInTheDocument();
  });

  it("mostra recebido total + quebra por fornecedor, consumido e medido", () => {
    render(
      <RelatorioCapTable
        rows={[
          buildRow({
            recebidoTotalT: 150,
            recebidoPorFornecedor: [
              { fornecedorNome: "Ipiranga", quantidadeT: 30 },
              { fornecedorNome: "Petrobras", quantidadeT: 120 },
            ],
            consumidoT: 45.5,
            medidoT: 40.2,
          }),
        ]}
      />
    );
    const row = screen.getByTestId("bi-relatorio-cap-row-2026-09");
    expect(row.textContent).toContain("150");
    expect(row.textContent).toContain("Ipiranga: 30");
    expect(row.textContent).toContain("Petrobras: 120");
    expect(row.textContent).toContain("45,5");
    expect(row.textContent).toContain("40,2");
  });

  it("diz por que o recebido pode ser diferente do saldo da conta de ligante", () => {
    render(<RelatorioCapTable rows={[buildRow({ recebidoTotalT: 10 })]} />);
    expect(screen.getByTestId("bi-relatorio-cap-section")).toHaveTextContent("O recebido soma as notas fiscais desta obra. A conta de ligante da usina soma as chegadas confirmadas, por isso os números podem ser diferentes.");
  });

  it("mostra — no medido quando null, distinto de zero", () => {
    render(<RelatorioCapTable rows={[buildRow({ recebidoTotalT: 10, medidoT: null })]} />);
    const row = screen.getByTestId("bi-relatorio-cap-row-2026-09");
    expect(row.textContent).toContain("—");
  });
});
