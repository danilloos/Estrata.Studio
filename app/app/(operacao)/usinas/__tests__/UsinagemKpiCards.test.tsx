import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { UsinagemKpiCards } from "../UsinagemKpiCards";
import type { UsinagemKpis } from "@/lib/domain/usinagem";

/**
 * T-108 — UsinagemKpiCards: apresentação pura, sem lógica de cálculo
 * (isso é testado em lib/domain/usinagem/kpis.test.ts).
 */

function buildKpis(overrides: Partial<UsinagemKpis> = {}): UsinagemKpis {
  return {
    lotesAvaliados: 0,
    lotesReprovados: 0,
    taxaReprovacaoPercent: null,
    lotesComTeor: 0,
    desvioMedioTeorPP: null,
    ...overrides,
  };
}

describe("UsinagemKpiCards", () => {
  it("mostra percentual + 'N de M avaliados' quando há dados", () => {
    render(
      <UsinagemKpiCards
        kpis={buildKpis({
          lotesAvaliados: 4,
          lotesReprovados: 1,
          taxaReprovacaoPercent: 25,
        })}
      />
    );
    const container = screen.getByTestId("usinagem-kpis");
    expect(container.textContent).toContain("25");
    expect(container.textContent).toContain("1 de 4 avaliados");
  });

  it("mostra — em vez de 0% quando nenhum lote foi avaliado", () => {
    render(<UsinagemKpiCards kpis={buildKpis()} />);
    const container = screen.getByTestId("usinagem-kpis");
    expect(container.textContent).toContain("—");
    expect(container.textContent).toContain("0 de 0 avaliados");
  });

  it("desvio médio de teor formatado com 2 casas + unidade p.p.", () => {
    render(
      <UsinagemKpiCards
        kpis={buildKpis({ desvioMedioTeorPP: 0.133, lotesComTeor: 3 })}
      />
    );
    const container = screen.getByTestId("usinagem-kpis");
    expect(container.textContent).toContain("0,13");
    expect(container.textContent).toContain("p.p.");
  });

  it("desvio — quando não há lote com teor+alvo", () => {
    render(<UsinagemKpiCards kpis={buildKpis({ desvioMedioTeorPP: null })} />);
    expect(screen.getByTestId("usinagem-kpis").textContent).toContain("—");
  });
});
