/**
 * Testes do CepChart (T-41) — carta Shewhart.
 *
 * Recharts renderiza SVG no DOM; em jsdom testamos estrutura (seção, empty
 * state, seletor, estatísticas) em vez de geometria. O callback de troca de
 * parâmetro é capturado via spy.
 */

import { useEffect, cloneElement, type ReactElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

// jsdom não mede o DOM: o ResponsiveContainer vira uma caixa de tamanho fixo (largura controlada pelo teste).
let larguraMock = 600;
vi.mock("recharts", async (importOriginal) => {
  const m = await importOriginal<typeof import("recharts")>();
  return {
    ...m,
    ResponsiveContainer: ({
      children,
      onResize,
    }: {
      children: ReactElement<{ width?: number; height?: number }>;
      onResize?: (w: number, h: number) => void;
    }) => {
      useEffect(() => onResize?.(larguraMock, 288), [onResize]);
      return cloneElement(children, { width: larguraMock, height: 288 });
    },
  };
});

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
    unidade: "%",
    pontos: [
      { data: "2026-08-01T12:00:00Z", valor: 99, foraControle: false, indice: 0, fichaId: "f1", fichaCodigo: "FE-0001" },
      { data: "2026-08-02T12:00:00Z", valor: 98.5, foraControle: false, indice: 1, fichaId: "f2", fichaCodigo: "FE-0002" },
      { data: "2026-08-03T12:00:00Z", valor: 100, foraControle: false, indice: 2, fichaId: null, fichaCodigo: null },
      { data: "2026-08-04T12:00:00Z", valor: 99.5, foraControle: false, indice: 3, fichaId: "f4", fichaCodigo: "FE-0004" },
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
    // Texto mudou de propósito (carta legível): diz o N real do cálculo e o que ele calcula.
    expect(screen.getByText(/ao menos 2 resultados .* limites de controle/)).toBeInTheDocument();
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
    // Rodapé em português claro (antes mostrava "−∞", jargão): só há limite superior.
    expect(body.textContent).toContain("só limite superior");
    expect(body.textContent).not.toContain("−∞");
  });
});

describe("CepChart — carta legível", () => {
  beforeEach(() => {
    larguraMock = 600;
  });

  const montar = (data: CepSeriesData | null) =>
    render(
      <CepChart data={data} parametroAtivo="grau_compactacao" parametros={PARAMETROS} onParametroChange={vi.fn()} />
    );
  const textosDoSvg = (c: HTMLElement) =>
    Array.from(c.querySelectorAll("[data-testid='cep-chart-canvas'] svg text")).map((t) => t.textContent ?? "");

  it("cada linha de referência tem rótulo escrito no gráfico, com o valor e a unidade", () => {
    const { container } = montar(seriesFixture());
    const t = textosDoSvg(container).join(" | ");
    expect(t).toContain("Limite superior 101,00%");
    expect(t).toContain("Limite inferior 97,00%");
    expect(t).toContain("Média 99,25%");
    expect(t).toContain("Controle superior (UCL) 101,14%");
    expect(t).toContain("Controle inferior (LCL) 97,36%");
    expect(t).toContain("Alvo 99,00%");
  });

  it("só limite superior: não desenha nem rotula limite inferior", () => {
    const { container } = montar(seriesFixture({ spec: { lse: 101, lie: null, target: null } }));
    const t = textosDoSvg(container).join(" | ");
    expect(t).toContain("Limite superior");
    expect(t).not.toContain("Limite inferior");
    expect(screen.queryByText(/Limite inferior de especificação/)).not.toBeInTheDocument();
  });

  it("tela estreita: o rótulo no gráfico encurta e o texto por extenso fica na legenda", () => {
    larguraMock = 360;
    const { container } = montar(seriesFixture());
    const t = textosDoSvg(container).join(" | ");
    expect(t).toContain("Lim. sup.");
    expect(t).not.toContain("Limite superior 101,00%");
    expect(screen.getByTestId("cep-legenda").textContent).toContain("Limite superior de especificação");
  });

  it("legenda de texto: nome por extenso, valor, e estilo do traço (não só cor)", () => {
    montar(seriesFixture());
    const leg = screen.getByTestId("cep-legenda");
    expect(leg.textContent).toContain("Limite superior de especificação");
    expect(leg.textContent).toContain("101,00%");
    expect(leg.textContent).toContain("Limite superior de controle (UCL = média + 3σ)");
    expect(leg.textContent).toContain("Média dos resultados (μ)");
    const estilos = Array.from(leg.querySelectorAll("[data-estilo]")).map((e) => e.getAttribute("data-estilo"));
    expect(estilos).toEqual(expect.arrayContaining(["continua", "tracejada", "pontilhada"]));
    // Marcas de ponto com forma e palavra.
    expect(leg.textContent).toContain("Dentro dos limites");
    expect(leg.textContent).toContain("Fora do controle");
    expect(leg.textContent).toContain("Fora da especificação");
  });

  it("eixos com título e unidade", () => {
    const { container } = montar(seriesFixture());
    const t = textosDoSvg(container);
    expect(t).toContain("Grau de compactação (%)");
    expect(t.some((x) => /Número da amostra/.test(x))).toBe(true);
  });

  it("marcas do eixo vertical com vírgula decimal", () => {
    const { container } = montar(seriesFixture());
    const ticks = textosDoSvg(container).filter((x) => /^\d+,\d{2}$/.test(x));
    expect(ticks.length).toBeGreaterThanOrEqual(3);
  });

  it("descrição para leitor de tela: quantos pontos, quantos fora, faixa de valores", () => {
    montar(
      seriesFixture({
        pontos: [
          { data: "2026-08-01T12:00:00Z", valor: 99, foraControle: false, indice: 0, fichaId: null, fichaCodigo: null },
          { data: "2026-08-02T12:00:00Z", valor: 104, foraControle: true, indice: 1, fichaId: null, fichaCodigo: null },
        ],
        n: 2,
      })
    );
    const img = screen.getByRole("img", { name: /Carta de controle de Grau de compactação/ });
    const nome = img.getAttribute("aria-label") ?? "";
    expect(nome).toContain("2 resultados");
    expect(nome).toContain("99,00%");
    expect(nome).toContain("104,00%");
    expect(nome).toContain("1 fora da especificação");
    expect(nome).toContain("1 fora dos limites de controle");
  });

  it("sem parada de Tab dentro do gráfico", () => {
    const { container } = montar(seriesFixture());
    const canvas = container.querySelector("[data-testid='cep-chart-canvas']")!;
    // tabindex="-1" (o invólucro da dica) não é parada de Tab; só tabindex >= 0 conta.
    expect(canvas.querySelector('[tabindex]:not([tabindex="-1"])')?.outerHTML.slice(0, 120)).toBeUndefined();
  });

  it("tabela equivalente recolhida: data local, valor, ficha de origem e situação em palavras", () => {
    montar(
      seriesFixture({
        pontos: [
          { data: "2026-08-02T01:30:00+00:00", valor: 99, foraControle: false, indice: 0, fichaId: "f1", fichaCodigo: "FE-0001" },
          { data: "2026-08-03T12:00:00Z", valor: 104, foraControle: true, indice: 1, fichaId: null, fichaCodigo: null },
        ],
        n: 2,
      })
    );
    const det = screen.getByTestId("cep-tabela");
    expect(det.tagName).toBe("DETAILS");
    expect(within(det).getByText("Ver dados em tabela")).toBeInTheDocument();
    const linhas = within(det).getAllByRole("row");
    expect(linhas).toHaveLength(3);
    // 01:30 UTC de 02/08 = 22:30 de 01/08 em Brasília.
    expect(linhas[1].textContent).toContain("01/08/2026");
    expect(linhas[1].textContent).toContain("99,00%");
    expect(linhas[1].textContent).toContain("Dentro dos limites");
    expect(within(linhas[1]).getByRole("link", { name: "FE-0001" })).toHaveAttribute("href", "/fichas/f1");
    expect(linhas[2].textContent).toContain("Fora da especificação e do controle");
    expect(linhas[2].textContent).toContain("sem ficha");
  });

  it("valor muito distante é mantido, avisado na descrição e na tabela", () => {
    const ps = [99, 99.2, 98.8, 99.1, 98.9, 150].map((valor, indice) => ({
      data: `2026-08-0${indice + 1}T12:00:00Z`, valor, foraControle: false, indice, fichaId: null, fichaCodigo: null,
    }));
    montar(seriesFixture({ pontos: ps, n: 6 }));
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("1 valor muito distante dos demais");
    expect(within(screen.getByTestId("cep-tabela")).getByText(/muito distante dos demais/)).toBeInTheDocument();
  });

  it("poucos dados: diz quantos resultados faltam e para quê", () => {
    montar(null);
    const v = screen.getByTestId("cep-chart-empty");
    expect(v.textContent).toContain("ao menos 2 resultados");
    expect(v.textContent).toContain("limites de controle");
  });
});

describe("CepChart — rótulos das linhas sem sobreposição (r10)", () => {
  beforeEach(() => {
    larguraMock = 600;
  });
  const pts = (valores: number[]) =>
    valores.map((valor, indice) => ({
      data: `2026-08-${String(indice + 1).padStart(2, "0")}T12:00:00Z`, valor, foraControle: false, indice, fichaId: null, fichaCodigo: null,
    }));
  const montar = (data: CepSeriesData) =>
    render(<CepChart data={data} parametroAtivo="grau_compactacao" parametros={PARAMETROS} onParametroChange={vi.fn()} />);
  /** Centro vertical de cada rótulo de linha, como o recharts desenhou (jsdom usa a mesma geometria: área de 220 px). */
  const ys = (c: HTMLElement) =>
    Array.from(c.querySelectorAll(".recharts-reference-line text")).map((t) => Number(t.getAttribute("y")));

  const CASOS: [string, Partial<CepSeriesData>][] = [
    ["normal (obra 01)", {}],
    [
      "valor absurdo 150",
      { pontos: pts([99, 99.2, 98.8, 99.1, 98.9, 99.3, 99, 98.7, 99.1, 150]), media: 104.14, desvio: 16.9, ucl: 152.48, lcl: 55.8, n: 10 },
    ],
    ["pontos iguais (UCL = Média = LCL)", { pontos: pts([99, 99, 99, 99, 99]), media: 99, desvio: 0, ucl: 99, lcl: 99, n: 5, spec: { lse: 101, lie: 97, target: 99 } }],
    ["teor com alvo", { media: 5.06, ucl: 5.73, lcl: 4.4, spec: { lse: 5.3, lie: 4.7, target: 5.0 }, pontos: pts([5.0, 5.1, 5.05, 5.2]) }],
  ];

  for (const largura of [360, 768, 1366]) {
    for (const [nome, extra] of CASOS) {
      it(`${nome} a ${largura} px: nenhum par de rótulos a menos de 14 px`, () => {
        larguraMock = largura;
        const { container } = montar(seriesFixture(extra));
        const y = ys(container).sort((a, b) => a - b);
        expect(y.length).toBeGreaterThanOrEqual(3);
        const apertados = y.slice(1).map((v, i) => v - y[i]).filter((d) => d < 14);
        expect(apertados).toEqual([]);
      });
    }
  }

  it("linhas de mesmo valor viram um rótulo só", () => {
    const { container } = montar(seriesFixture({ pontos: pts([99, 99, 99, 99, 99]), media: 99, desvio: 0, ucl: 99, lcl: 99, n: 5 }));
    const t = Array.from(container.querySelectorAll(".recharts-reference-line text")).map((x) => x.textContent);
    expect(t).toContain("UCL, Média e LCL 99,00%");
    expect(t.filter((x) => /^(UCL|Média|Controle)/.test(x ?? "")).length).toBe(1);
  });

  it("rótulo acima da linha, com folga (não riscado por ela); afastado da linha, um traço-guia liga os dois", () => {
    const { container } = montar(seriesFixture());
    const linhas = Array.from(container.querySelectorAll(".recharts-reference-line")).map((g) => ({
      linha: Number(g.querySelector("line")!.getAttribute("y1")),
      rotulo: Number(g.querySelector("text")!.getAttribute("y")),
      guia: g.querySelector("[data-guia]") !== null,
    }));
    for (const l of linhas) {
      // O rótulo nunca fica no mesmo nível da linha (a linha atravessaria o texto)...
      expect(Math.abs(l.rotulo - l.linha), JSON.stringify(l)).toBeGreaterThanOrEqual(8);
      // ...e quando saiu do lugar padrão (9 px acima) há guia.
      if (Math.abs(l.linha - 9 - l.rotulo) > 1) expect(l.guia, JSON.stringify(l)).toBe(true);
    }
    expect(linhas.some((l) => l.guia)).toBe(true);
  });

  it("losango 'fora do controle': série longa com um ponto além de 3σ e dentro da especificação", () => {
    const valores = [...Array.from({ length: 29 }, (_, i) => (i % 2 ? 99.05 : 98.95)), 100.0];
    const media = valores.reduce((a, b) => a + b, 0) / valores.length;
    const desvio = Math.sqrt(valores.reduce((a, v) => a + (v - media) ** 2, 0) / (valores.length - 1));
    const ucl = media + 3 * desvio;
    expect(100.0).toBeGreaterThan(ucl); // a premissa do caso
    const ps = pts(valores).map((p) => ({ ...p, foraControle: p.valor > ucl }));
    const { container } = montar(seriesFixture({ pontos: ps, media, desvio, ucl, lcl: media - 3 * desvio, n: 30 }));
    const canvas = container.querySelector("[data-testid='cep-chart-canvas']")!;
    const losangos = Array.from(canvas.querySelectorAll("polygon")).filter((p) => (p.getAttribute("points") ?? "").trim().split(/\s+/).length === 4);
    const triangulos = Array.from(canvas.querySelectorAll("polygon")).filter((p) => (p.getAttribute("points") ?? "").trim().split(/\s+/).length === 3);
    expect(losangos).toHaveLength(1);
    expect(triangulos).toHaveLength(0);
    expect(screen.getByTestId("cep-tabela").textContent).toContain("Fora do controle");
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("1 fora dos limites de controle");
  });
});
