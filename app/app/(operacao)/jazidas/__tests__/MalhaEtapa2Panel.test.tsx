import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MalhaEtapa2Panel } from "../MalhaEtapa2Panel";
import type { JazidaMalhaRow } from "@/lib/jazida_amostragem/schema";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const criarMalhaActionMock = vi.fn();
vi.mock("../amostragem_actions", () => ({
  criarMalhaAction: (input: unknown) => criarMalhaActionMock(input),
}));

const JAZIDA_ID = "11111111-1111-1111-1111-111111111111";

function malha(overrides: Partial<JazidaMalhaRow> = {}): JazidaMalhaRow {
  return { id: "m-1", jazida_id: JAZIDA_ID, raio_m: 30, observacao: null, ...overrides };
}

describe("T-126 MalhaEtapa2Panel", () => {
  beforeEach(() => {
    criarMalhaActionMock.mockReset().mockResolvedValue({ ok: true, malhaId: "m-2" });
  });

  it("mostra estado vazio quando não há malha", () => {
    render(<MalhaEtapa2Panel jazidaId={JAZIDA_ID} malhas={[]} />);
    expect(screen.getByText(/Nenhuma malha registrada/i)).toBeInTheDocument();
  });

  it("lista as malhas existentes com o raio", () => {
    render(<MalhaEtapa2Panel jazidaId={JAZIDA_ID} malhas={[malha({ raio_m: 25 })]} />);
    expect(screen.getByText(/25/)).toBeInTheDocument();
  });

  it("cria malha com centro+4 satélites: chama criarMalhaAction com jazidaId+coordenadas+codigo_base", async () => {
    render(<MalhaEtapa2Panel jazidaId={JAZIDA_ID} malhas={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova malha" }));
    fireEvent.change(screen.getByTestId("malha-codigo-base"), { target: { value: "M1" } });
    fireEvent.change(screen.getByTestId("malha-latitude"), { target: { value: "-19.9" } });
    fireEvent.change(screen.getByTestId("malha-longitude"), { target: { value: "-44.1" } });

    fireEvent.click(screen.getByTestId("malha-salvar"));

    await waitFor(() =>
      expect(criarMalhaActionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          jazida_id: JAZIDA_ID,
          codigo_base: "M1",
          latitude: -19.9,
          longitude: -44.1,
        })
      )
    );
  });
});
