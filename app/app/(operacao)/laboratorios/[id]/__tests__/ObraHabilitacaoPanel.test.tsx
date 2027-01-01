import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ObraHabilitacaoPanel } from "../ObraHabilitacaoPanel";

vi.mock("../../actions", () => ({
  toggleObraLaboratorioAction: vi.fn(),
}));

const PROPS = {
  laboratorioId: "lab-1",
  obras: [{ id: "o-1", nome: "Obra Um" }],
  habilitadas: [{ obra_id: "o-1", ativa: true }],
};

describe("ObraHabilitacaoPanel: só quem gere a obra muda", () => {
  it("quem gere a obra vê a caixa", () => {
    render(<ObraHabilitacaoPanel {...PROPS} podeMudar={["o-1"]} />);
    expect(screen.getByTestId("obra-lab-toggle-o-1")).toBeInTheDocument();
  });

  it("os demais veem o estado (Habilitado), sem a caixa", () => {
    render(<ObraHabilitacaoPanel {...PROPS} podeMudar={[]} />);
    expect(screen.queryByTestId("obra-lab-toggle-o-1")).toBeNull();
    expect(screen.getByText("Obra Um")).toBeInTheDocument();
    expect(screen.getByText("Habilitado")).toBeInTheDocument();
  });
});
