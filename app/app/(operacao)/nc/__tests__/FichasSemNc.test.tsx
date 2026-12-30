import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { FichasSemNc } from "../FichasSemNc";

const F = { id: "f1", codigo: "FE-0001", feCode: "FE20", obraId: "o1", obraNome: "Obra A", criadoEm: "2026-12-01T10:00:00Z" };

describe("FichasSemNc (0230)", () => {
  it("lista cada ficha com link para ela", () => {
    render(<FichasSemNc fichas={[F, { ...F, id: "f2", codigo: "FE-0002" }]} mostrarObra={false} />);
    const bloco = screen.getByTestId("nc-fichas-sem-nc");
    expect(bloco).toHaveTextContent("Fichas reprovadas ou não conformes sem NC em aberto (2)");
    expect(screen.getAllByRole("link", { name: "Abrir ficha" })[0]).toHaveAttribute("href", "/fichas/f1");
    expect(bloco).not.toHaveTextContent("Obra A");
  });
  it("em todas as obras, diz a obra", () => {
    render(<FichasSemNc fichas={[F]} mostrarObra />);
    expect(screen.getByTestId("nc-fichas-sem-nc")).toHaveTextContent("Obra A");
  });
  it("sem fichas não mostra nada", () => {
    const { container } = render(<FichasSemNc fichas={[]} mostrarObra={false} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("B3a: a data é a da criação da ficha, escrita como tal (não finge ser a da reprovação)", () => {
    render(<FichasSemNc fichas={[F]} mostrarObra={false} />);
    const bloco = screen.getByTestId("nc-fichas-sem-nc");
    expect(bloco).toHaveTextContent("criada em 01/12/2026");
    expect(bloco).not.toHaveTextContent(/reprovada em/i);
  });
  it("B3b: falha na leitura diz que não deu para carregar, em vez de sumir", () => {
    render(<FichasSemNc fichas={[]} mostrarObra={false} erro />);
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível carregar as fichas reprovadas ou não conformes/i);
  });
  it("B3b: lista cortada pelo limite avisa que há mais", () => {
    render(<FichasSemNc fichas={[F]} mostrarObra={false} limitado />);
    expect(screen.getByTestId("nc-fichas-sem-nc")).toHaveTextContent(/mais recentes/i);
  });
});
