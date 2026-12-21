import { describe, it, expect } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { PerfilFiltros } from "../PerfilFiltros";

// Valores inventados: duas zonas e três trechos homogêneos (o TH-03 é maior que o limite de 30 km).
const THS = [
  { codigo: "TH-01", zona: "Rural", kmIni: 0, kmFim: 12.5 },
  { codigo: "TH-02", zona: "Urbana", kmIni: 12.52, kmFim: 15 },
  { codigo: "TH-03", zona: "Rural", kmIni: 20, kmFim: 60 },
];
const montar = (extra: Record<string, unknown> = {}) =>
  render(
    <PerfilFiltros
      concessaoId="c"
      eixos={[]}
      eixoId="e"
      de={{ valor: 0 }}
      ate={{ valor: 10 }}
      zonas={["Rural", "Urbana"]}
      ths={THS}
      {...extra}
    />
  );
const opcoes = (el: HTMLElement) => within(el).getAllByRole("option").map((o) => o.textContent);

describe("PerfilFiltros: zona e trecho homogêneo", () => {
  it("sem zona nem TH nos marcos, os dois seletores não aparecem", () => {
    render(<PerfilFiltros concessaoId="c" eixos={[]} eixoId="e" de={{ valor: 1 }} ate={{ valor: 2 }} />);
    expect(screen.queryByLabelText("Zona")).toBeNull();
    expect(screen.queryByLabelText("Trecho homogêneo")).toBeNull();
  });
  it("zona: Todas e só as zonas presentes; TH: Todos e cada TH com a faixa de km", () => {
    montar();
    expect(opcoes(screen.getByLabelText("Zona"))).toEqual(["Todas", "Rural", "Urbana"]);
    expect(opcoes(screen.getByLabelText("Trecho homogêneo"))).toEqual([
      "Todos",
      "TH-01 · km 0,000 a 12,500",
      "TH-02 · km 12,520 a 15,000",
      "TH-03 · km 20,000 a 60,000",
    ]);
  });
  it("escolher a zona só estreita a lista de TH", () => {
    montar();
    fireEvent.change(screen.getByLabelText("Zona"), { target: { value: "Urbana" } });
    expect(opcoes(screen.getByLabelText("Trecho homogêneo"))).toEqual(["Todos", "TH-02 · km 12,520 a 15,000"]);
    expect(screen.getByLabelText("Do marco km")).toHaveValue("0");
  });
  it("escolher um TH preenche Do marco km e Até o marco km com a faixa dele", () => {
    montar();
    fireEvent.change(screen.getByLabelText("Trecho homogêneo"), { target: { value: "TH-02" } });
    expect(screen.getByLabelText("Do marco km")).toHaveValue("12,52");
    expect(screen.getByLabelText("Até o marco km")).toHaveValue("15");
  });
  it("TH maior que 30 km: preenche os primeiros 30 km e mostra o aviso do limite", () => {
    montar();
    fireEvent.change(screen.getByLabelText("Trecho homogêneo"), { target: { value: "TH-03" } });
    expect(screen.getByLabelText("Do marco km")).toHaveValue("20");
    expect(screen.getByLabelText("Até o marco km")).toHaveValue("50");
    expect(screen.getByText(/Até 30 km por consulta/)).toBeInTheDocument();
    expect(screen.getByTestId("perfil-th-cortado")).toHaveTextContent("30 km");
  });
  it("valores vindos do URL aparecem escolhidos; os selects ficam no formulário GET", () => {
    const { container } = montar({ zonaSel: "Rural", thSel: "TH-01" });
    expect(screen.getByLabelText("Zona")).toHaveValue("Rural");
    expect(screen.getByLabelText("Trecho homogêneo")).toHaveValue("TH-01");
    const form = container.querySelector("form[data-testid='perfil-filtros']") as HTMLFormElement;
    expect(form.querySelector("select[name='zona']")).not.toBeNull();
    expect(form.querySelector("select[name='th']")).not.toBeNull();
  });
  it("selects com largura total e altura mínima de toque, como os campos de km", () => {
    montar();
    const cls = screen.getByLabelText("Zona").className;
    expect(cls).toContain("w-full");
    expect(cls).toContain("min-h-11");
  });
  it("mostra Zona e Trecho homogêneo do intervalo ao lado do Trecho SNV; omite quando não há", () => {
    const { rerender } = montar({ trechosSnv: ["999BBA0010"], zonasNoIntervalo: ["Rural", "Urbana"], thsNoIntervalo: ["TH-01", "TH-02"] });
    expect(screen.getByTestId("perfil-zonas")).toHaveTextContent("Zona: Rural, Urbana");
    expect(screen.getByTestId("perfil-ths")).toHaveTextContent("Trecho homogêneo: TH-01, TH-02");
    rerender(
      <PerfilFiltros concessaoId="c" eixos={[]} eixoId="e" de={{ valor: 0 }} ate={{ valor: 10 }} trechosSnv={["999BBA0010"]} zonasNoIntervalo={[]} thsNoIntervalo={[]} />
    );
    expect(screen.queryByTestId("perfil-zonas")).toBeNull();
    expect(screen.queryByTestId("perfil-ths")).toBeNull();
  });
});

describe("PerfilFiltros", () => {
  it("o botão usa as classes que existem no CSS (btn btn-fill), não btn-primary", () => {
    render(<PerfilFiltros concessaoId="c" eixos={[]} eixoId="e" de={{ valor: 1 }} ate={{ valor: 2 }} />);
    const cls = screen.getByRole("button", { name: "Mostrar perfil" }).className;
    expect(cls).toContain("btn-fill");
    expect(cls).not.toContain("btn-primary");
  });
});
