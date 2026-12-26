import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { CilindrosLigados } from "../CilindrosLigados";

describe("CilindrosLigados", () => {
  it("não mostra nada quando nenhum cilindro está ligado", () => {
    const { container } = render(<CilindrosLigados cilindros={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("lista cada cilindro com a posição e um link para a moldagem, no cilindro", () => {
    render(
      <CilindrosLigados
        cilindros={[
          { id: "c1", moldagemId: "m1", numero: 1, codigo: "CPC-0001-1", posicao: "cp1" },
          { id: "c2", moldagemId: "m1", numero: 2, codigo: "CPC-0001-2", posicao: "cp2" },
        ]}
      />
    );
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["CPC-0001-1", "CPC-0001-2"]);
    expect(links[0].getAttribute("href")).toBe("/concreto/m1#cilindro-1");
    expect(links[1].getAttribute("href")).toBe("/concreto/m1#cilindro-2");
    expect(screen.getByText(/CP 1/)).toBeTruthy();
    expect(screen.getByText(/CP 2/)).toBeTruthy();
  });
});
