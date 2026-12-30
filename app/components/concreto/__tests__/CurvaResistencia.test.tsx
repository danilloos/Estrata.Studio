import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CurvaResistencia } from "../CurvaResistencia";

describe("CurvaResistencia", () => {
  it("mostra o esperado de cada idade e diz em texto qual rompimento ficou abaixo", () => {
    render(
      <CurvaResistencia
        fck={30}
        cimento="normal"
        rompimentos={[
          { idadeDias: 28, mpa: 28.4 },
          { idadeDias: 7, mpa: 21 },
        ]}
      />
    );
    const linha = (nome: string) => within(screen.getByRole("row", { name: new RegExp(`^${nome}`) }));
    expect(linha("7 dias").getByText("18,2 MPa")).toBeInTheDocument();
    expect(linha("7 dias").getByText("21 MPa")).toBeInTheDocument();
    expect(linha("28 dias").getByText("28,4 MPa, abaixo do esperado")).toBeInTheDocument();
    expect(screen.getAllByTestId("rompimento-ok")).toHaveLength(1);
    expect(screen.getAllByTestId("rompimento-abaixo")).toHaveLength(1);
    expect(screen.getByText(/cimento: Normal \(CP I e CP II\)/)).toBeInTheDocument();
  });

  it("rompimento fora das idades comuns ganha linha própria; depois de 28 dias o esperado é o fck", () => {
    render(<CurvaResistencia fck={40} cimento="rapido" rompimentos={[{ idadeDias: 63, mpa: 45 }]} />);
    expect(screen.getByRole("row", { name: /^63 dias 40 MPa 45 MPa$/ })).toBeInTheDocument();
  });

  it("sem fck não desenha nada", () => {
    const { container } = render(<CurvaResistencia fck={0} cimento="normal" rompimentos={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
