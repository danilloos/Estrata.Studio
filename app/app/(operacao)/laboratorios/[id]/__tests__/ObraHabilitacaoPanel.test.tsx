import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { ObraHabilitacaoPanel } from "../ObraHabilitacaoPanel";

vi.mock("../../actions", () => ({
  toggleObraLaboratorioAction: vi.fn(),
}));

const PROPS = {
  laboratorioId: "lab-1",
  obras: [{ id: "o-1", nome: "Obra Um" }],
  habilitadas: [{ obra_id: "o-1", ativa: true }],
};

describe("ObraHabilitacaoPanel — papel leitor (T-214 D2)", () => {
  it("quem escreve ve o toggle de habilitacao", () => {
    render(<ObraHabilitacaoPanel {...PROPS} />);
    expect(screen.getByTestId("obra-lab-toggle-o-1")).toBeInTheDocument();
  });

  it("leitor ve o estado (Habilitado) mas nao o toggle", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <ObraHabilitacaoPanel {...PROPS} />
      </PodeEscreverProvider>,
    );
    expect(screen.queryByTestId("obra-lab-toggle-o-1")).toBeNull();
    expect(screen.getByText("Obra Um")).toBeInTheDocument();
    expect(screen.getByText("Habilitado")).toBeInTheDocument();
  });
});
