/**
 * Testes do QualidadeDashboard (T-40.0).
 *
 * Padrão espelhado em outras UIs (lotes/nfe/ensaio):
 *   - Mock next/navigation.useRouter para capturar push().
 *   - Fixture tipada KpiDashboardData com overrides por teste.
 *
 * Cobre:
 *   - Renderização dos 4 cards principais.
 *   - FP médio mostra placeholder "Pendente T-32".
 *   - Drilldown click navega para /fichas com filtro.
 *   - Empty state quando sem dados.
 *   - Detalhamento de pendências por status.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QualidadeDashboard } from "../QualidadeDashboard";
import type { KpiDashboardData } from "@/lib/qualidade/queries";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
}));

// ---- Fixtures ----

function buildData(
  overrides: Partial<KpiDashboardData["cards"]> = {}
): KpiDashboardData {
  return {
    anoMes: "2026-08",
    ano: 2026,
    mes: 8,
    cards: {
      ensaiosNoMes: { valor: 12, total: 15 },
      taxaNc: { percentual: 20.0, reprovados: 3, validados: 12 },
      fpMedio: { valor: null, pendente: true },
      pendencias: { total: 5, rascunho: 2, emColeta: 2, emEnsaio: 1 },
      cep: [],
      ...overrides,
    },
  };
}

describe("QualidadeDashboard", () => {
  beforeEach(() => {
    pushMock.mockReset();
  });

  // ------------------------------------------------------------------------
  // Renderização básica
  // ------------------------------------------------------------------------

  it("renderiza header com mês/ano de referência (agosto/2026)", () => {
    render(<QualidadeDashboard data={buildData()} />);
    expect(
      screen.getByText(/Qualidade da obra/)
    ).toBeInTheDocument();
    expect(screen.getByText(/agosto\/2026/)).toBeInTheDocument();
  });

  it("renderiza 4 KPI cards com data-testid específico", () => {
    render(<QualidadeDashboard data={buildData()} />);
    expect(screen.getByTestId("kpi-card-ensaios-no-mes")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-card-taxa-nc")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-card-fp-medio")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-card-pendencias")).toBeInTheDocument();
  });

  it("card 'Ensaios no mês' mostra valor 12 e total 15", () => {
    render(<QualidadeDashboard data={buildData()} />);
    const card = screen.getByTestId("kpi-card-ensaios-no-mes");
    expect(card.textContent).toContain("12");
    expect(card.textContent).toContain("de 15");
  });

  it("card 'Taxa NC' mostra 20% (vírgula decimal pt-BR)", () => {
    render(<QualidadeDashboard data={buildData()} />);
    const card = screen.getByTestId("kpi-card-taxa-nc");
    expect(card.textContent).toContain("20");
    expect(card.textContent).toContain("%");
  });

  it("card 'FP médio' mostra '—' quando não há lotes com FP calculado (T-32)", () => {
    render(<QualidadeDashboard data={buildData()} />);
    const card = screen.getByTestId("kpi-card-fp-medio");
    expect(card.textContent).toContain("—");
    // T-32: drilldown para /lotes (onde os lotes com FP estão)
    expect(card.getAttribute("data-drilldown-href")).toBe("/lotes");
  });

  it("card 'FP médio' mostra valor real quando há lotes com FP calculado (T-32)", () => {
    render(
      <QualidadeDashboard
        data={buildData({
          fpMedio: { valor: 0.944, pendente: false },
        })}
      />
    );
    const card = screen.getByTestId("kpi-card-fp-medio");
    expect(card.textContent).toContain("0,944");
  });

  // ------------------------------------------------------------------------
  // Drilldown
  // ------------------------------------------------------------------------

  it("click em 'Ensaios no mês' navega para /fichas?status=validado", () => {
    render(<QualidadeDashboard data={buildData()} />);
    const card = screen.getByTestId("kpi-card-ensaios-no-mes");
    fireEvent.click(card);
    expect(pushMock).toHaveBeenCalledWith("/fichas?status=validado");
  });

  it("click em 'Taxa NC' navega para /fichas?status=reprovado", () => {
    render(<QualidadeDashboard data={buildData()} />);
    fireEvent.click(screen.getByTestId("kpi-card-taxa-nc"));
    expect(pushMock).toHaveBeenCalledWith("/fichas?status=reprovado");
  });

  it("click em 'Pendências' navega para /fichas?status=rascunho", () => {
    render(<QualidadeDashboard data={buildData()} />);
    fireEvent.click(screen.getByTestId("kpi-card-pendencias"));
    expect(pushMock).toHaveBeenCalledWith("/fichas?status=rascunho");
  });

  // ------------------------------------------------------------------------
  // Empty state
  // ------------------------------------------------------------------------

  it("mostra empty state quando total ensaios + pendências = 0", () => {
    render(
      <QualidadeDashboard
        data={buildData({
          ensaiosNoMes: { valor: 0, total: 0 },
          taxaNc: { percentual: null, reprovados: 0, validados: 0 },
          pendencias: { total: 0, rascunho: 0, emColeta: 0, emEnsaio: 0 },
        })}
      />
    );
    expect(screen.getByTestId("qualidade-empty-state")).toBeInTheDocument();
    expect(screen.queryByTestId("qualidade-cards-grid")).toBeNull();
  });

  it("não mostra detalhamento quando pendências.total === 0", () => {
    render(
      <QualidadeDashboard
        data={buildData({
          pendencias: { total: 0, rascunho: 0, emColeta: 0, emEnsaio: 0 },
        })}
      />
    );
    expect(screen.queryByTestId("qualidade-detalhamento")).toBeNull();
  });

  // ------------------------------------------------------------------------
  // Detalhamento por status
  // ------------------------------------------------------------------------

  it("detalhamento mostra contagem por status (rascunho/em_coleta/em_ensaio)", () => {
    render(<QualidadeDashboard data={buildData()} />);
    const det = screen.getByTestId("qualidade-detalhamento");
    expect(det).toBeInTheDocument();
    expect(
      screen.getByTestId("qualidade-det-rascunho").textContent
    ).toContain("2");
    expect(
      screen.getByTestId("qualidade-det-em-coleta").textContent
    ).toContain("2");
    expect(
      screen.getByTestId("qualidade-det-em-ensaio").textContent
    ).toContain("1");
  });

  // ------------------------------------------------------------------------
  // Edge case — Taxa NC null (sem amostras no mês)
  // ------------------------------------------------------------------------

  it("card 'Taxa NC' mostra '—' quando percentual é null (sem amostras)", () => {
    render(
      <QualidadeDashboard
        data={buildData({
          taxaNc: { percentual: null, reprovados: 0, validados: 0 },
          pendencias: { total: 3, rascunho: 3, emColeta: 0, emEnsaio: 0 },
        })}
      />
    );
    const card = screen.getByTestId("kpi-card-taxa-nc");
    expect(card.textContent).toContain("—");
  });

  // ------------------------------------------------------------------------
  // Frase-resumo (revisão de comunicação, 2026-08-20)
  // ------------------------------------------------------------------------

  describe("frase-resumo", () => {
    it("com reprovados, diz quantos de quantos e o percentual", () => {
      render(<QualidadeDashboard data={buildData()} />);
      const resumo = screen.getByTestId("qualidade-resumo");
      expect(resumo.textContent).toContain("3 de 15 ensaios reprovados");
      expect(resumo.textContent).toContain("20%");
    });

    it("sem reprovados, afirma a ausência em vez de mostrar zero", () => {
      render(
        <QualidadeDashboard
          data={buildData({
            taxaNc: { percentual: 0, reprovados: 0, validados: 15 },
          })}
        />
      );
      const resumo = screen.getByTestId("qualidade-resumo");
      expect(resumo.textContent).toContain("Nenhuma não conformidade");
      expect(resumo.textContent).toContain("15 ensaios concluídos");
    });

    it("sem ensaio concluído, não inventa conformidade", () => {
      render(
        <QualidadeDashboard
          data={buildData({
            taxaNc: { percentual: null, reprovados: 0, validados: 0 },
          })}
        />
      );
      expect(screen.getByTestId("qualidade-resumo").textContent).toContain(
        "Nenhum ensaio concluído"
      );
    });

    it("singulariza 1 ensaio e 1 ficha", () => {
      render(
        <QualidadeDashboard
          data={buildData({
            taxaNc: { percentual: 100, reprovados: 1, validados: 0 },
            pendencias: { total: 1, rascunho: 1, emColeta: 0, emEnsaio: 0 },
          })}
        />
      );
      const resumo = screen.getByTestId("qualidade-resumo");
      expect(resumo.textContent).toContain("1 de 1 ensaio reprovado");
      expect(resumo.textContent).toContain("1 ficha aguarda conclusão");
    });

    it("omite a parte de pendências quando não há nenhuma", () => {
      render(
        <QualidadeDashboard
          data={buildData({
            pendencias: { total: 0, rascunho: 0, emColeta: 0, emEnsaio: 0 },
          })}
        />
      );
      expect(screen.getByTestId("qualidade-resumo").textContent).not.toContain(
        "aguarda"
      );
    });
  });

  it("estado vazio oferece ação, não só o caminho da tela", () => {
    render(
      <QualidadeDashboard
        data={buildData({
          ensaiosNoMes: { valor: 0, total: 0 },
          pendencias: { total: 0, rascunho: 0, emColeta: 0, emEnsaio: 0 },
        })}
      />
    );
    const cta = screen.getByTestId("qualidade-empty-cta");
    expect(cta.getAttribute("href")).toBe("/fichas");
  });
});
