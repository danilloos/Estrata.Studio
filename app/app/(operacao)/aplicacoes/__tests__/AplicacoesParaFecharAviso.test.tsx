import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AplicacoesParaFecharAviso } from "../AplicacoesParaFecharAviso";

describe("AplicacoesParaFecharAviso (T-250 6c, DECISÃO-92)", () => {
  it("aplicação da descarga de dia anterior ainda aberta: destaque com link para fechar na /descarga", () => {
    render(<AplicacoesParaFecharAviso quantidade={2} />);
    expect(screen.getByRole("status")).toHaveTextContent(/2 aplicações da descarga de dias anteriores ainda abertas/);
    expect(screen.getByRole("link", { name: /Fechar na descarga/ })).toHaveAttribute("href", "/descarga");
  });

  it("singular e nada quando não há", () => {
    const { rerender, container } = render(<AplicacoesParaFecharAviso quantidade={1} />);
    expect(screen.getByRole("status")).toHaveTextContent(/1 aplicação da descarga de dia anterior ainda aberta/);
    rerender(<AplicacoesParaFecharAviso quantidade={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});
