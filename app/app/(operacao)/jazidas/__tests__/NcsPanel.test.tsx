import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NcsPanel } from "../NcsPanel";
import type { JazidaNcRow } from "@/lib/jazida_ciclo/schema";

/**
 * T-122b — NCs CRUD (criar + listar + transição de status).
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const criarNcActionMock = vi.fn();
const atualizarNcActionMock = vi.fn();

vi.mock("../ciclo_actions", () => ({
  criarNcAction: (input: unknown) => criarNcActionMock(input),
  atualizarNcAction: (id: string, jazidaId: string, input: unknown) =>
    atualizarNcActionMock(id, jazidaId, input),
}));

const JAZIDA_ID = "11111111-1111-1111-1111-111111111111";
const NC_ID = "22222222-2222-2222-2222-222222222222";

function ncRow(overrides: Partial<JazidaNcRow> = {}): JazidaNcRow {
  return {
    id: NC_ID,
    jazida_id: JAZIDA_ID,
    severidade: "maior",
    item_key: null,
    descricao: "Divergência de coordenadas entre Anexo 3 e KMZ",
    status: "aberta",
    justificativa: null,
    rastreabilidade: null,
    ...overrides,
  };
}

describe("T-122b NcsPanel", () => {
  beforeEach(() => {
    criarNcActionMock.mockReset().mockResolvedValue({ ok: true, id: NC_ID });
    atualizarNcActionMock.mockReset().mockResolvedValue({ ok: true });
  });

  it("mostra estado vazio sem NCs", () => {
    render(<NcsPanel jazidaId={JAZIDA_ID} ncs={[]} />);
    expect(screen.getByText(/Nenhuma NC registrada/i)).toBeInTheDocument();
  });

  it("lista as NCs existentes com severidade e status", () => {
    render(<NcsPanel jazidaId={JAZIDA_ID} ncs={[ncRow()]} />);
    expect(screen.getByText(/Divergência de coordenadas/)).toBeInTheDocument();
    expect(screen.getByText("Maior")).toBeInTheDocument();
    expect(screen.getAllByText("Aberta").length).toBeGreaterThan(0);
  });

  it("abre o form de nova NC e chama criarNcAction", async () => {
    // Arrange
    render(<NcsPanel jazidaId={JAZIDA_ID} ncs={[]} />);

    // Act
    fireEvent.click(screen.getByTestId("nova-nc-abrir"));
    fireEvent.change(screen.getByTestId("nova-nc-descricao"), {
      target: { value: "Sem coordenadas confiáveis" },
    });
    fireEvent.click(screen.getByTestId("nova-nc-salvar"));

    // Assert
    await waitFor(() =>
      expect(criarNcActionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          jazida_id: JAZIDA_ID,
          descricao: "Sem coordenadas confiáveis",
        })
      )
    );
  });

  it("exige justificativa para marcar como justificada", () => {
    // Arrange
    render(<NcsPanel jazidaId={JAZIDA_ID} ncs={[ncRow()]} />);

    // Act
    fireEvent.change(screen.getByTestId(`nc-status-${NC_ID}`), {
      target: { value: "justificada" },
    });

    // Assert — campo de justificativa aparece quando status=justificada
    expect(screen.getByTestId(`nc-justificativa-${NC_ID}`)).toBeInTheDocument();
  });

  it("chama atualizarNcAction ao mudar status para resolvida", async () => {
    // Arrange
    render(<NcsPanel jazidaId={JAZIDA_ID} ncs={[ncRow()]} />);

    // Act
    fireEvent.change(screen.getByTestId(`nc-status-${NC_ID}`), {
      target: { value: "resolvida" },
    });
    fireEvent.click(screen.getByTestId(`nc-salvar-${NC_ID}`));

    // Assert — jazida_id precisa vir no payload, não só nos 2 args prévios:
    // atualizarNcAction valida o payload com NC_FORM_SCHEMA, que exige
    // jazida_id; bug real achado ao vivo (Verificado ao vivo §Handoff T-122b)
    // onde o payload esquecia o campo e o Zod rejeitava com "Verifique os
    // campos." sem nenhum teste anterior pegar, porque usava
    // objectContaining sem checar jazida_id explicitamente.
    await waitFor(() =>
      expect(atualizarNcActionMock).toHaveBeenCalledWith(
        NC_ID,
        JAZIDA_ID,
        expect.objectContaining({ jazida_id: JAZIDA_ID, status: "resolvida" })
      )
    );
  });
});
