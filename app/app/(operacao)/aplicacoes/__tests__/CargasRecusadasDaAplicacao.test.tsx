import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import { CargasRecusadasDaAplicacao } from "../[id]/CargasRecusadasDaAplicacao";

const C = {
  id: "c-1", codigo: "K7M2-Q9T6", dataHora: "2026-12-09T15:30:00Z", km: 10.5, faixa: "faixa_1", temperaturaC: 120,
  faixaChegada: { min: 140, max: 165 }, observacao: "Voltou para a usina",
};

describe("CargasRecusadasDaAplicacao (0204, P7)", () => {
  it("sem recusada: não mostra nada", () => {
    const { container } = render(<CargasRecusadasDaAplicacao cargas={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("mostra a carga recusada só para leitura, com o motivo e sem tonelada nem botão", () => {
    render(<CargasRecusadasDaAplicacao cargas={[C]} />);
    expect(screen.getByText(/K7M2-Q9T6/)).toBeInTheDocument();
    expect(screen.getByText(/120 °C.*fora da faixa.*140.*165/s)).toBeInTheDocument();
    expect(screen.getByText(/Voltou para a usina/)).toBeInTheDocument();
    expect(screen.getByText(/não entram na soma/i)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bt\b/);
  });
});
