import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { gruposNoIntervalo } from "@/lib/domain/sondagem/faixa_estrutura";
import { montarEstruturas, type CamadaEstrutura, type PontoEstrutura } from "@/lib/domain/sondagem/janela_estrutura";

vi.mock("@/lib/sondagem/estrutura_queries", () => ({}));

import { FaixaEstrutura } from "../FaixaEstrutura";

const cam = (funcao: string, materialCod: string | null, espessuraCm: number, materialTexto: string | null = null): CamadaEstrutura => ({ funcao, materialCod, materialTexto, espessuraCm });
const CA_BRITA = (r: number, b: number) => [cam("revestimento", "concreto_asfaltico", r), cam("base", "brita_graduada", b), cam("subleito", null, 30)];
const pt = (id: string, km: number, over: Partial<PontoEstrutura> = {}): PontoEstrutura => ({
  id, km, origem: "janela", projetoId: "p", rodovia: "BR-999/BA", via: "principal", faixa: "faixa_1", lado: "LD", tipoPista: "dupla",
  sentido: "crescente", conferida: true, recenciaEm: "2026-01-01T00:00:00Z", camadas: CA_BRITA(5, 15), ...over,
});

function abrir(pontos: PontoEstrutura[], extra: { semFuncao?: string[]; semEstado?: string[] } = {}) {
  const dados = {
    grupos: gruposNoIntervalo(montarEstruturas(pontos), 10, 20),
    codigos: Object.fromEntries(pontos.map((p) => [p.id, `PV-${p.id}`])),
    semFuncao: extra.semFuncao ?? [],
    semEstado: extra.semEstado ?? [],
  };
  return render(<FaixaEstrutura de={10} ate={20} margem={{ esq: 64, dir: 16 }} larguraMin={280} leitura={{ ok: true, dados }} />);
}

describe("FaixaEstrutura", () => {
  it("sem janela no intervalo não aparece nada", () => {
    const { container } = abrir([pt("a", 40)]);
    expect(container).toBeEmptyDOMElement();
  });

  it("falha de leitura aparece como erro", () => {
    render(<FaixaEstrutura de={10} ate={20} margem={{ esq: 64, dir: 16 }} larguraMin={280} leitura={{ ok: false }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler as janelas");
  });

  it("janelas iguais dão transição estimada, com o aviso; diferentes dão mudança de estrutura com o motivo", () => {
    abrir([pt("a", 11), pt("b", 14), pt("c", 18, { camadas: [cam("revestimento", "concreto_asfaltico", 5), cam("base", "solo_cimento", 15)] })]);
    expect(screen.getAllByTestId("transicao")).toHaveLength(1);
    expect(screen.getAllByTestId("mudanca-estrutura")).toHaveLength(1);
    expect(screen.getByText("Entre janelas, a estrutura é estimada por transição gradual. Não é medida.")).toBeInTheDocument();
    expect(screen.getByText(/O material muda na camada Base: de "Brita graduada" para "Solo-cimento"/)).toBeInTheDocument();
    const legenda = screen.getByRole("list", { name: "Legenda da estrutura" });
    for (const m of ["Concreto asfáltico", "Brita graduada", "Solo-cimento", "Subleito"]) expect(within(legenda).getByText(m)).toBeInTheDocument();
  });

  it("a coluna abre o detalhe pelo teclado, com o testemunho dando a espessura e o aviso de diferença", () => {
    abrir([pt("a", 11), pt("t", 11, { origem: "testemunho", camadas: [cam("revestimento", "concreto_asfaltico", 7)] })]);
    const coluna = screen.getByRole("button", { name: "PV-a, km 11,000, janela e testemunho, 22 cm" });
    fireEvent.keyDown(coluna, { key: "Enter" });
    expect(coluna).toHaveAttribute("aria-pressed", "true");
    const detalhe = screen.getByTestId("detalhe-estrutura");
    expect(within(detalhe).getByRole("link", { name: "PV-t" })).toHaveAttribute("href", "/sondagens/t");
    expect(within(detalhe).getByRole("row", { name: "Revestimento Concreto asfáltico 7 Testemunho" })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("a janela mede 5 cm e o testemunho mede 7 cm");
  });

  it("muitos materiais escritos à mão não enchem a legenda", () => {
    abrir([11, 12, 13, 14, 15].map((km) => pt(String(km), km, { camadas: [cam("base", null, 10, `Saibro ${km}`)] })));
    expect(screen.getByText("Outro: 5 materiais (nome no detalhe da coluna)")).toBeInTheDocument();
  });

  it("janelas muito próximas pedem um intervalo menor", () => {
    abrir([pt("a", 11), pt("b", 11.02), pt("c", 15)]);
    expect(screen.getByText(/mostre um intervalo menor/)).toBeInTheDocument();
  });

  it("rascunho e dado incompleto são marcados", () => {
    abrir([pt("a", 11, { conferida: false, faixa: null })]);
    expect(screen.getByRole("button", { name: /PV-a.*em rascunho, dados incompletos/ })).toBeInTheDocument();
    expect(screen.getByText("Rascunho")).toBeInTheDocument();
    expect(screen.getByText("* Dados incompletos")).toBeInTheDocument();
  });

  it("escolhe o sentido e o acostamento; a pista simples aparece nos dois sentidos", () => {
    abrir([
      pt("a", 11),
      pt("b", 12, { sentido: "decrescente" }),
      pt("s", 15, { tipoPista: "simples" }),
      pt("ac", 13, { faixa: "acostamento" }),
    ]);
    const colunas = () => screen.getAllByRole("button", { name: /km/ }).map((b) => b.getAttribute("aria-label")!.split(",")[0]);
    expect(colunas()).toEqual(["PV-a", "PV-s"]);
    fireEvent.click(screen.getByRole("radio", { name: "Decrescente" }));
    expect(colunas()).toEqual(["PV-b", "PV-s"]);
    fireEvent.click(screen.getByRole("radio", { name: "Acostamento LD" }));
    expect(colunas()).toEqual(["PV-ac"]);
  });

  it("o que ficou de fora é dito com o código", () => {
    abrir([], { semFuncao: ["PV-9"], semEstado: ["PV-8"] });
    expect(screen.getByText(/falta a função de alguma camada: PV-9/)).toBeInTheDocument();
    expect(screen.getByText(/a rodovia está sem o estado.*PV-8/)).toBeInTheDocument();
  });
});
