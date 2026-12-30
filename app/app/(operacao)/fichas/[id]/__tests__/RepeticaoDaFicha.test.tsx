import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { RepeticaoDaFicha } from "../RepeticaoDaFicha";

describe("RepeticaoDaFicha", () => {
  it("diz qual ficha ela repete e qual a repetiu, com link", () => {
    render(
      <RepeticaoDaFicha
        repete={{ id: "f1", codigo: "PCS-000001", status: "validado" }}
        repetidaPor={[{ id: "f3", codigo: "PCS-000003", status: "em_ensaio" }]}
      />,
    );
    expect(screen.getByRole("link", { name: "PCS-000001" })).toHaveAttribute("href", "/fichas/f1");
    expect(screen.getByRole("link", { name: "PCS-000003" })).toHaveAttribute("href", "/fichas/f3");
    expect(screen.getByTestId("ficha-repeticao")).toHaveTextContent("Este ensaio repete a ficha PCS-000001");
  });

  it("ficha sem repetição não mostra nada", () => {
    const { container } = render(<RepeticaoDaFicha repete={null} repetidaPor={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
