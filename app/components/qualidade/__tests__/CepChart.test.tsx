/**
 * Testes do CepChart (T-41) — carta Shewhart.
 *
 * Recharts renderiza SVG no DOM; em jsdom testamos estrutura (seção, empty
 * state, seletor, estatísticas) em vez de geometria. O callback de troca de
 * parâmetro é capturado via spy.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CepChart, formatarValorTooltip } from "../CepChart";
import type { CepSeriesData } from "@/lib/cep/series";
import type { ParametroFPChave } from "@/lib/domain/ciclo_vida_pavimento/parametros_fp";

describe("formatarValorTooltip", () => {
  it("3 casas com vírgula decimal", () => {
    expect(formatarValorTooltip(98.5)).toBe("98,500");
    expect(formatarValorTooltip(0)).toBe("0,000");
  });
  it("sem valor numérico (recharts 3 pode mandar undefined) não lança e devolve vazio", () => {
    expect(formatarValorTooltip(undefined)).toBe("");
    expect(formatarValorTooltip("x")).toBe("");
  });
});

const PARAMETROS: { chave: ParametroFPChave; label: string }[] = [
  { chave: "grau_compactacao", label: "Grau de compactação" },
  { chave: "teor_betume", label: "Teor de betume (ligante)" },
];

/** Fixture de série com N pontos dentro dos limites. */
function seriesFixture(
  opts: Partial<CepSeriesData> = {}
): CepSeriesData {
  return {
    parametro: "grau_compactacao",
    label: "Grau de compactação",
    pontos: [
      { data: "2026-08-01", valor: 99, foraControle: false, indice: 0 },
      { data: "2026-08-02", valor: 98.5, foraControle: false, indice: 1 },
      { data: "2026-08-03", valor: 100, foraControle: false, indice: 2 },
      { data: "2026-08-04", valor: 99.5, foraControle: false, indice: 3 },
    ],
    media: 99.25,
    desvio: 0.629,
    ucl: 101.137,
    lcl: 97.363,
    spec: { lse: 101, lie: 97, target: 99 },
    n: 4,
    ...opts,
  };
}

describe("CepChart", () => {
  it("renderiza a seção com título e descrição", () => {
    render(
      <CepChart
        data={seriesFixture()}
        parametroAtivo="grau_compactacao"
        parametros={PARAMETROS}
        onParametroChange={vi.fn()}
      />
    );
    expect(screen.getByText(/Controle estatístico de processo/)).toBeInTheDocument();
    expect(screen.getByText(/Carta Shewhart/)).toBeInTheDocument();
  });

  it("renderiza o corpo do gráfico quando há dados (≥2 pontos)", () => {
    render(
      <CepChart
        data={seriesFixture()}
        parametroAtivo="grau_compactacao"
        parametros={PARAMETROS}
        onParametroChange={vi.fn()}
      />
    );
    expect(screen.getByTestId("cep-chart-body")).toBeInTheDocument();
    expect(screen.queryByTestId("cep-chart-empty")).not.toBeInTheDocument();
  });

  it("mostra empty state quando data é null (<2 pontos)", () => {
    render(
      <CepChart
        data={null}
        parametroAtivo="grau_compactacao"
        parametros={PARAMETROS}
        onParametroChange={vi.fn()}
      />
    );
    expect(screen.getByTestId("cep-chart-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("cep-chart-body")).not.toBeInTheDocument();
    expect(screen.getByText(/mínimo 2 amostras/)).toBeInTheDocument();
  });

  it("renderiza estatísticas μ/σ/UCL/LCL no corpo", () => {
    render(
      <CepChart
        data={seriesFixture()}
        parametroAtivo="grau_compactacao"
        parametros={PARAMETROS}
        onParametroChange={vi.fn()}
      />
    );
    const body = screen.getByTestId("cep-chart-body");
    // μ = 99.250, σ = 0.629, formatados com vírgula pt-BR.
    expect(body.textContent).toContain("Média");
    expect(body.textContent).toContain("99,250");
    expect(body.textContent).toContain("Desvio");
    expect(body.textContent).toContain("UCL");
    expect(body.textContent).toContain("LCL");
  });

  it("mostra contagem de amostras e especificação no rodapé", () => {
    render(
      <CepChart
        data={seriesFixture()}
        parametroAtivo="grau_compactacao"
        parametros={PARAMETROS}
        onParametroChange={vi.fn()}
      />
    );
    const body = screen.getByTestId("cep-chart-body");
    expect(body.textContent).toContain("4 amostra(s)");
    expect(body.textContent).toContain("97,00");
    expect(body.textContent).toContain("101,00");
  });

  it("renderiza seletor de parâmetro quando há >1 opção", () => {
    render(
      <CepChart
        data={seriesFixture()}
        parametroAtivo="grau_compactacao"
        parametros={PARAMETROS}
        onParametroChange={vi.fn()}
      />
    );
    // SegmentedControl expõe role="radiogroup" + aria-label.
    expect(
      screen.getByRole("radiogroup", { name: /Selecionar parâmetro CEP/ })
    ).toBeInTheDocument();
    expect(screen.getByText("Grau de compactação")).toBeInTheDocument();
    expect(screen.getByText("Teor de betume (ligante)")).toBeInTheDocument();
  });

  it("não renderiza seletor quando há só 1 parâmetro", () => {
    render(
      <CepChart
        data={seriesFixture()}
        parametroAtivo="grau_compactacao"
        parametros={[PARAMETROS[0]]}
        onParametroChange={vi.fn()}
      />
    );
    expect(
      screen.queryByRole("radiogroup", { name: /Selecionar parâmetro CEP/ })
    ).not.toBeInTheDocument();
  });

  it("chama onParametroChange ao clicar em outra opção", () => {
    const onChange = vi.fn();
    render(
      <CepChart
        data={seriesFixture()}
        parametroAtivo="grau_compactacao"
        parametros={PARAMETROS}
        onParametroChange={onChange}
      />
    );
    fireEvent.click(screen.getByText("Teor de betume (ligante)"));
    expect(onChange).toHaveBeenCalledWith("teor_betume");
  });

  it("lida com especificação unilateral (só LSE, sem LIE)", () => {
    render(
      <CepChart
        data={seriesFixture({
          spec: { lse: 5.3, lie: null, target: 5.0 },
        })}
        parametroAtivo="teor_betume"
        parametros={PARAMETROS}
        onParametroChange={vi.fn()}
      />
    );
    const body = screen.getByTestId("cep-chart-body");
    // Rodapé mostra −∞ quando LIE é null.
    expect(body.textContent).toContain("−∞");
  });
});
