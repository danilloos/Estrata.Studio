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
    expect(within(linhas()[0]).getByText(/✓ Confere/)).toBeInTheDocument();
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
