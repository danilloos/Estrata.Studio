import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { GradeGraficoGranulometria } from "../GradeGraficoGranulometria";

const PONTOS = [
  { mm: 19.1, rotulo: '3/4"', passante: 96.5, min: 90, max: 100 },
  { mm: 12.7, rotulo: '1/2"', passante: 12.4, min: 5, max: 15 },
  { mm: 0.075, rotulo: "nº 200", passante: 0.4, min: null, max: null },
];

describe("GradeGraficoGranulometria", () => {
  it("mostra título, legenda da faixa de trabalho e tabela acessível com os pontos", () => {
    render(<GradeGraficoGranulometria pontos={PONTOS} titulo="Brita 3/4&quot;" />);
    expect(screen.getByTestId("grade-grafico-granulometria")).toBeDefined();
    expect(screen.getByText(/Distribuição granulométrica/)).toBeDefined();
    expect(screen.getByText(/Faixa de trabalho/)).toBeDefined();
    const tabela = screen.getByTestId("grade-grafico-granulometria-tabela");
    expect(tabela.textContent).toContain("96,5");
    expect(tabela.textContent).toContain("nº 200");
  });

  it("sem pontos: orienta preencher o peneiramento em vez de desenhar gráfico vazio", () => {
    render(<GradeGraficoGranulometria pontos={[]} />);
    expect(screen.getByText(/Preencha o retido acumulado/)).toBeDefined();
    expect(screen.queryByTestId("grade-grafico-granulometria-tabela")).toBeNull();
  });
});
