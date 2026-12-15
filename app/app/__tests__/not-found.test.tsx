import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import NotFound from "../not-found";
import { NOME_PRODUTO } from "@/lib/brand";

// Mesma página para quem está e para quem não está logado: não sabe nada da sessão e não revela se o endereço existe.
describe("página não encontrada", () => {
  it("diz em português o que houve e o que fazer", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "Página não encontrada" })).toBeInTheDocument();
    expect(
      screen.getByText("O endereço pode estar errado ou você pode não ter acesso a esta página."),
    ).toBeInTheDocument();
  });

  it("tem um único caminho de saída: o botão para a tela inicial", () => {
    render(<NotFound />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/");
    expect(links[0]).toHaveTextContent("Ir para o início");
  });

  it("usa o nome do produto da marca e nenhum texto em inglês do Next", () => {
    const { container } = render(<NotFound />);
    expect(container.textContent).toContain(NOME_PRODUTO);
    expect(container.textContent).not.toMatch(/could not be found|This page/i);
  });
});
