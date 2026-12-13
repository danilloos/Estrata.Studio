import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { KpiFaixa } from "../KpiFaixa";
import { HOME_KPIS_ZERO } from "@/lib/home/schema";

/**
 * T-153 — faixa de indicadores ACIMA do mapa, sucede o `KpiOverlay` que
 * ficava sobreposto (`absolute`) e escondia parte do mapa.
 */
describe("T-153 KpiFaixa", () => {
  it("renderiza os 4 indicadores base em cards compactos", () => {
    // Arrange / Act
    const { container } = render(<KpiFaixa kpis={HOME_KPIS_ZERO} />);

    // Assert
    const cards = container.querySelectorAll("[data-kpi-card]");
    expect(cards).toHaveLength(4);
    for (const card of cards) {
      expect(card).toHaveAttribute("data-size", "sm");
    }
  });

  it("acrescenta os 3 indicadores extras quando fornecidos", () => {
    // Arrange / Act
    const { container } = render(
      <KpiFaixa
        kpis={HOME_KPIS_ZERO}
        extras={{ trechosMonitorados: 5, alertasAtivos: 2, tarefasAtivas: 3 }}
      />
    );

    // Assert
    expect(container.querySelectorAll("[data-kpi-card]")).toHaveLength(7);
    // T-166: "Trecho" passou a se chamar "Segmento" na UI.
    expect(screen.getByText("Segmentos monitorados")).toBeInTheDocument();
    expect(screen.getByText("Alertas ativos")).toBeInTheDocument();
    expect(screen.getByText("Minhas tarefas")).toBeInTheDocument();
  });
});
