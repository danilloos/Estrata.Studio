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

  it("mostra o aviso de divergência junto do cilindro que a tem, e só dele", () => {
    render(
      <CilindrosLigados
        cilindros={[
          { id: "c1", moldagemId: "m1", numero: 1, codigo: "CPC-0001-1", posicao: "cp1" },
          { id: "c2", moldagemId: "m1", numero: 2, codigo: "CPC-0001-2", posicao: "cp2" },
        ]}
        divergencias={{
          c1: [
            {
              campo: "data",
              rotulo: "Data da moldagem",
              cadastro: "05/12/2026",
              ficha: "01/12/2026",
              motivo: "Data errada",
              aviso: "Data da moldagem: o cadastro foi corrigido para 05/12/2026 e a ficha tem 01/12/2026. Motivo da correção: Data errada. A ficha não muda.",
            },
          ],
        }}
      />
    );
    const avisos = screen.getAllByTestId("aviso-divergencia");
    expect(avisos).toHaveLength(1);
    expect(avisos[0].textContent).toContain("A ficha não muda.");
    expect(avisos[0].closest("ul")?.closest("li")?.textContent).toContain("CPC-0001-1");
  });
});
