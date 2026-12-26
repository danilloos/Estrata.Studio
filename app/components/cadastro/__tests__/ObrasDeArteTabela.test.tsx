import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { ObraDeArteLinha } from "@/lib/cadastro/obras/schema";
import { ObrasDeArteTabela } from "../ObrasDeArteTabela";

const obra = (extra: Partial<ObraDeArteLinha> = {}): ObraDeArteLinha => ({
  id: "o1",
  rodovia: "RD-001",
  uf: "BA",
  tipo: "ponte",
  nome: "Ponte do Rio Claro",
  kmInicial: 10,
  kmFinal: 10.12,
  extensaoM: 120,
  ...extra,
});

const linhas = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const celulas = (i: number) => within(linhas()[i]).getAllByRole("cell").map((c) => c.textContent);

describe("ObrasDeArteTabela", () => {
  it("as colunas pedidas, na ordem", () => {
    render(<ObrasDeArteTabela obras={[obra()]} />);
    const cabecalhos = within(screen.getByRole("table")).getAllByRole("columnheader").map((c) => c.textContent);
    expect(cabecalhos).toEqual([
      "Rodovia",
      "UF",
      "Tipo",
      "Nome",
      "Km inicial",
      "Km final",
      "Extensão do inventário",
      "Comprimento entre os km",
      "Aviso",
    ]);
  });

  it("uma linha: rodovia, UF, tipo por extenso, nome, km e metros em pt-BR", () => {
    render(<ObrasDeArteTabela obras={[obra()]} />);
    expect(celulas(0).slice(0, 8)).toEqual(["RD-001", "BA", "Ponte", "Ponte do Rio Claro", "10,000", "10,120", "120 m", "120 m"]);
  });

  it("extensão e comprimento que batem: texto 'Confere', sem aviso de divergência", () => {
    render(<ObrasDeArteTabela obras={[obra()]} />);
    const confere = within(linhas()[0]).getByText("Confere");
    expect(confere).toHaveAttribute("data-status", "conforme");
    expect(screen.queryByText(/divergência/i)).toBeNull();
  });

  it("divergência: aviso com texto e a diferença em metros, não só cor", () => {
    render(<ObrasDeArteTabela obras={[obra({ extensaoM: 200, kmInicial: 5, kmFinal: 5.23 })]} />);
    const aviso = within(linhas()[0]).getByText(/Divergência de 30 m/);
    expect(aviso).toBeInTheDocument();
    expect(aviso.closest("[data-status]")?.getAttribute("data-tone")).toBe("attention");
  });

  it("passarela sem extensão no inventário: sem comparação, com texto que diz isso", () => {
    render(<ObrasDeArteTabela obras={[obra({ tipo: "passarela", nome: null, extensaoM: null })]} />);
    const c = celulas(0);
    expect(c[2]).toBe("Passarela");
    expect(c[3]).toBe("—");
    expect(c[6]).toBe("—");
    expect(within(linhas()[0]).getByText("Sem extensão no inventário")).toBeInTheDocument();
  });

  it("mantém a ordem recebida da leitura", () => {
    render(<ObrasDeArteTabela obras={[obra({ id: "a", nome: "Ponte A" }), obra({ id: "b", nome: "Ponte B", kmInicial: 12, kmFinal: 12.12 })]} />);
    expect(celulas(0)[3]).toBe("Ponte A");
    expect(celulas(1)[3]).toBe("Ponte B");
  });
});

describe("ObrasDeArteTabela: cartões no celular", () => {
  it("a tabela só aparece de md para cima; os cartões só abaixo de md", () => {
    render(<ObrasDeArteTabela obras={[obra()]} />);
    expect(screen.getByRole("table").closest("[data-testid='tabela-obras-de-arte']")!.className).toMatch(/\bhidden\b.*\bmd:block\b/);
    expect(screen.getByTestId("cartoes-obras-de-arte").className).toContain("md:hidden");
  });

  it("um cartão por obra: rodovia e UF, tipo, nome, km inicial a final e extensão", () => {
    render(<ObrasDeArteTabela obras={[obra(), obra({ id: "o2", tipo: "passarela", nome: null, extensaoM: null, kmInicial: 12, kmFinal: 12.03 })]} />);
    const cartoes = within(screen.getByTestId("cartoes-obras-de-arte")).getAllByRole("listitem");
    expect(cartoes).toHaveLength(2);
    expect(cartoes[0]).toHaveTextContent("RD-001 · BA");
    expect(cartoes[0]).toHaveTextContent("Ponte");
    expect(cartoes[0]).toHaveTextContent("Ponte do Rio Claro");
    expect(cartoes[0]).toHaveTextContent("km 10,000 a 10,120");
    expect(cartoes[0]).toHaveTextContent("120 m");
    expect(cartoes[1]).toHaveTextContent("Passarela");
    expect(cartoes[1]).toHaveTextContent("Sem nome");
    expect(cartoes[1]).toHaveTextContent("Sem extensão no inventário");
  });

  it("o cartão não rola de lado: sem largura mínima", () => {
    render(<ObrasDeArteTabela obras={[obra()]} />);
    expect(screen.getByTestId("cartoes-obras-de-arte").innerHTML).not.toMatch(/min-w-\[/);
  });
});
