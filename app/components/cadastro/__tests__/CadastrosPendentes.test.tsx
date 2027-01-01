import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CadastroPendente } from "@/lib/domain/cadastro_pendente";
import { CadastrosPendentes, QuemResolveCadastro } from "../CadastrosPendentes";

const trecho: CadastroPendente = { tipo: "sem_trecho", itens: [], posso_resolver: false, resolvem: ["Ana", "Bia"] };
const usina: CadastroPendente = { tipo: "sem_usina", itens: [], posso_resolver: true, resolvem: ["Ana"] };

describe("CadastrosPendentes", () => {
  it("quem resolve vê o atalho; os outros, o nome de quem resolve", () => {
    render(<CadastrosPendentes obraId="o1" pendencias={[trecho, usina]} titulo="Cadastros que faltam" />);
    expect(screen.getByRole("heading", { name: "Cadastros que faltam" })).toBeInTheDocument();
    expect(screen.getByText("Quem resolve: Ana e Bia.")).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Abrir as usinas" })).toHaveAttribute("href", "/usinas");
  });

  it("mostra só os tipos da tela", () => {
    render(<CadastrosPendentes obraId="o1" pendencias={[trecho, usina]} tipos={["sem_trecho"]} />);
    expect(screen.getByText(/não tem trecho/)).toBeInTheDocument();
    expect(screen.queryByText(/usina/i)).toBeNull();
  });

  it("nada a mostrar: não desenha; leitura que falhou: diz que falhou", () => {
    const { container, rerender } = render(<CadastrosPendentes obraId="o1" pendencias={[]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CadastrosPendentes obraId="o1" pendencias={[trecho]} tipos={["sem_usina"]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CadastrosPendentes obraId="o1" pendencias={null} />);
    expect(screen.getByText(/Não foi possível conferir os cadastros que faltam/)).toBeInTheDocument();
  });

  it("sem nome de quem resolve: manda pedir ao administrador", () => {
    render(<QuemResolveCadastro obraId="o1" pendencias={[{ ...trecho, resolvem: [] }]} tipo="sem_trecho" />);
    expect(screen.getByText("Peça ao administrador.")).toBeInTheDocument();
  });
});
