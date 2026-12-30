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

  it("abertura fina sai com o valor inteiro, sem arredondar para uma casa", () => {
    render(
      <GradeGraficoGranulometria
        pontos={[
          { mm: 0.15, rotulo: "nº 100", passante: 3.2, min: null, max: null },
          { mm: 0.075, rotulo: "nº 200", passante: 0.4, min: null, max: null },
        ]}
      />
    );
    const linhas = [...screen.getByTestId("grade-grafico-granulometria-tabela").querySelectorAll("tbody tr")];
    expect(linhas.map((l) => l.querySelector("td")?.textContent)).toEqual(["0,15", "0,075"]);
    const desenho = screen.getByTestId("grade-grafico-granulometria-desenho");
    expect(desenho.textContent).toContain("0,075");
    expect(desenho.textContent).toContain("nº 200");
  });

  it("ponto fora da faixa: marca no desenho, escreve o limite e avisa na tabela", () => {
    render(
      <GradeGraficoGranulometria
        pontos={[
          { mm: 4.8, rotulo: "nº 4", passante: 50, min: 50, max: 60 },
          { mm: 0.42, rotulo: "nº 40", passante: 25, min: 12, max: 22 },
          { mm: 0.075, rotulo: "nº 200", passante: 2, min: 3, max: 8 },
        ]}
      />
    );
    expect(screen.getAllByTestId("ponto-fora-da-faixa")).toHaveLength(2);
    expect(screen.getByText("Peneira nº 40: 25 %, máx. 22 %")).toBeDefined();
    expect(screen.getByText("Peneira nº 200: 2 %, mín. 3 %")).toBeDefined();
    expect(screen.getAllByText(/fora da faixa$/)).toHaveLength(2);
  });

  it("sem faixa ou com um limite só, nenhum ponto é dado como fora (mesma regra do cálculo)", () => {
    render(<GradeGraficoGranulometria pontos={[{ mm: 4.8, rotulo: "nº 4", passante: 70, min: null, max: 60 }]} />);
    expect(screen.queryByTestId("ponto-fora-da-faixa")).toBeNull();
  });

  it("sem pontos: orienta preencher o peneiramento em vez de desenhar gráfico vazio", () => {
    render(<GradeGraficoGranulometria pontos={[]} />);
    expect(screen.getByText(/Preencha o retido acumulado/)).toBeDefined();
    expect(screen.queryByTestId("grade-grafico-granulometria-tabela")).toBeNull();
  });
});
