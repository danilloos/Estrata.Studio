/**
 * Testes do ProducaoAplicacaoChart (T-102) — smoke estrutural, mesmo padrão
 * do CepChart: Recharts renderiza SVG no jsdom, então testamos seção, corpo,
 * legendas e empty state em vez de geometria.
 */

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProducaoAplicacaoChart, formatarToneladasTooltip } from "../ProducaoAplicacaoChart";
import type { BiMensalRow } from "@/lib/bi/schema";

describe("formatarToneladasTooltip", () => {
  it("formata em pt-BR com uma casa e sufixo t", () => {
    expect(formatarToneladasTooltip(1234.56)).toBe("1.234,6 t");
    expect(formatarToneladasTooltip("80")).toBe("80 t");
    expect(formatarToneladasTooltip(0)).toBe("0 t");
  });
  it("sem valor (recharts 3 pode mandar undefined) mostra traço, não NaN", () => {
    expect(formatarToneladasTooltip(undefined)).toBe("—");
  });
});

function rowFixture(
  mes: string,
  produzidaT: number,
  aplicadaT: number
): BiMensalRow {
  return { mes, mesLabel: `${mes.slice(5, 7)}/${mes.slice(2, 4)}`, produzidaT, aplicadaT };
}

describe("ProducaoAplicacaoChart", () => {
  it("renderiza a seção com título e descrição", () => {
    render(<ProducaoAplicacaoChart rows={[rowFixture("2026-09", 100, 80)]} />);
    expect(screen.getByTestId("bi-producao-aplicada-section")).toBeInTheDocument();
    expect(screen.getByText(/Produzida × Aplicada/)).toBeInTheDocument();
    expect(screen.getByText(/lotes usinados vs aplicações/)).toBeInTheDocument();
  });

  it("renderiza o corpo do gráfico quando há dados", () => {
    render(<ProducaoAplicacaoChart rows={[rowFixture("2026-08", 120, 90), rowFixture("2026-09", 100, 80)]} />);
    expect(screen.getByTestId("bi-producao-aplicada-body")).toBeInTheDocument();
    expect(screen.queryByTestId("bi-producao-aplicada-empty")).not.toBeInTheDocument();
  });

  it("monta o container responsivo do Recharts dentro do corpo", () => {
    // Legend/eixos do Recharts não renderizam no jsdom (ResponsiveContainer
    // sem dimensões) — as legendas das séries são validadas no smoke visual.
    const { container } = render(
      <ProducaoAplicacaoChart rows={[rowFixture("2026-09", 100, 80)]} />
    );
    const body = screen.getByTestId("bi-producao-aplicada-body");
    expect(body.querySelector(".recharts-responsive-container")).toBeInTheDocument();
    expect(container).toBeTruthy();
  });

  it("mostra empty state quando todos os meses são zero", () => {
    render(
      <ProducaoAplicacaoChart
        rows={[rowFixture("2026-08", 0, 0), rowFixture("2026-09", 0, 0)]}
      />
    );
    expect(screen.getByTestId("bi-producao-aplicada-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("bi-producao-aplicada-body")).not.toBeInTheDocument();
    expect(screen.getByText(/Sem produção nem aplicação/)).toBeInTheDocument();
  });
});
