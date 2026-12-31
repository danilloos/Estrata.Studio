import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AmostragemPanel } from "../AmostragemPanel";
import type { AmostraRow } from "@/lib/jazida_amostragem/schema";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const criarAmostraActionMock = vi.fn();
const descartarAmostraActionMock = vi.fn();
vi.mock("../amostragem_actions", () => ({
  criarAmostraAction: (jazidaId: string, input: unknown) =>
    criarAmostraActionMock(jazidaId, input),
  descartarAmostraAction: (jazidaId: string, input: unknown) =>
    descartarAmostraActionMock(jazidaId, input),
}));

const JAZIDA_ID = "11111111-1111-1111-1111-111111111111";
const CAMADA_ID = "22222222-2222-2222-2222-222222222222";

function amostra(overrides: Partial<AmostraRow> = {}): AmostraRow {
  return {
    id: "a-1",
    ponto_coleta_camada_id: CAMADA_ID,
    codigo: "AM-000001",
    massa_kg: 65,
    numero_lacre: "L-01",
    finalidade: "contraprova",
    status: "guardada",
    data_coleta: "2026-09-08",
    data_descarte: null,
    motivo_descarte: null,
    observacao: null,
    ...overrides,
  };
}

describe("T-126 AmostragemPanel", () => {
  beforeEach(() => {
    criarAmostraActionMock.mockReset().mockResolvedValue({ ok: true, id: "a-2", codigo: "AM-000002" });
    descartarAmostraActionMock.mockReset().mockResolvedValue({ ok: true });
  });

  it("mostra estado vazio quando não há camadas com horizonte aproveitável", () => {
    render(<AmostragemPanel jazidaId={JAZIDA_ID} camadasAproveitaveis={[]} amostras={[]} />);
    expect(screen.getByText(/Nenhuma camada aproveitável cadastrada/i)).toBeInTheDocument();
  });

  it("lista amostras existentes com código e status", () => {
    render(
      <AmostragemPanel
        jazidaId={JAZIDA_ID}
        camadasAproveitaveis={[{ id: CAMADA_ID, label: "PC-01 · camada 1" }]}
        amostras={[amostra()]}
      />
    );
    expect(screen.getByText("AM-000001")).toBeInTheDocument();
    expect(screen.getByText(/Guardada/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Imprimir etiqueta da amostra AM-000001" })).toHaveAttribute("href", "/etiquetas/jazida?amostra=a-1");
  });

  it("cria nova amostra chamando criarAmostraAction", async () => {
    render(
      <AmostragemPanel
        jazidaId={JAZIDA_ID}
        camadasAproveitaveis={[{ id: CAMADA_ID, label: "PC-01 · camada 1" }]}
        amostras={[]}
      />
    );
    fireEvent.click(screen.getByTestId(`amostra-nova-${CAMADA_ID}`));
    fireEvent.change(screen.getByTestId(`amostra-massa-${CAMADA_ID}`), { target: { value: "65" } });
    fireEvent.change(screen.getByTestId(`amostra-lacre-${CAMADA_ID}`), { target: { value: "L-02" } });
    fireEvent.click(screen.getByTestId(`amostra-salvar-${CAMADA_ID}`));

    await waitFor(() =>
      expect(criarAmostraActionMock).toHaveBeenCalledWith(
        JAZIDA_ID,
        expect.objectContaining({ ponto_coleta_camada_id: CAMADA_ID, numero_lacre: "L-02" })
      )
    );
  });

  it("descarta amostra guardada exigindo motivo", async () => {
    render(
      <AmostragemPanel
        jazidaId={JAZIDA_ID}
        camadasAproveitaveis={[{ id: CAMADA_ID, label: "PC-01 · camada 1" }]}
        amostras={[amostra()]}
      />
    );
    fireEvent.click(screen.getByTestId("amostra-descartar-a-1"));
    fireEvent.change(screen.getByTestId("amostra-motivo-descarte-a-1"), {
      target: { value: "Prazo de guarda expirado" },
    });
    fireEvent.click(screen.getByTestId("amostra-confirmar-descarte-a-1"));

    await waitFor(() =>
      expect(descartarAmostraActionMock).toHaveBeenCalledWith(
        JAZIDA_ID,
        expect.objectContaining({ amostra_id: "a-1", motivo_descarte: "Prazo de guarda expirado" })
      )
    );
  });

  it("não mostra botão descartar para amostra já descartada", () => {
    render(
      <AmostragemPanel
        jazidaId={JAZIDA_ID}
        camadasAproveitaveis={[{ id: CAMADA_ID, label: "PC-01 · camada 1" }]}
        amostras={[amostra({ status: "descartada", data_descarte: "2026-09-01" })]}
      />
    );
    expect(screen.queryByTestId("amostra-descartar-a-1")).not.toBeInTheDocument();
  });
});
