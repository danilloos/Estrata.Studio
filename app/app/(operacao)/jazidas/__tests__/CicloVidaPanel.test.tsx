import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CicloVidaPanel } from "../CicloVidaPanel";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import type { JazidaEtapaRow, EvidenciaStatusRow } from "@/lib/jazida_ciclo/schema";

/**
 * T-122a — timeline das 4 etapas + checklist automático + gate de liberação.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const criarEtapaActionMock = vi.fn();
const atualizarEtapaActionMock = vi.fn();
const liberarEtapaActionMock = vi.fn();

vi.mock("../ciclo_actions", () => ({
  criarEtapaAction: (input: unknown) => criarEtapaActionMock(input),
  atualizarEtapaAction: (id: string, jazidaId: string, input: unknown) =>
    atualizarEtapaActionMock(id, jazidaId, input),
  liberarEtapaAction: (id: string, jazidaId: string) => liberarEtapaActionMock(id, jazidaId),
}));

const JAZIDA_ID = "11111111-1111-1111-1111-111111111111";
const ETAPA_ID = "22222222-2222-2222-2222-222222222222";

function etapaRow(overrides: Partial<JazidaEtapaRow> = {}): JazidaEtapaRow {
  return {
    id: ETAPA_ID,
    jazida_id: JAZIDA_ID,
    etapa: "etapa_1",
    revisao: 1,
    ativa: true,
    status: "em_andamento",
    data_inicio: null,
    data_conclusao: null,
    responsavel: null,
    origem_dado: "campo",
    liberado_por: null,
    liberada_em: null,
    observacao: null,
    ...overrides,
  };
}

describe("T-122a CicloVidaPanel", () => {
  beforeEach(() => {
    criarEtapaActionMock.mockReset().mockResolvedValue({ ok: true, id: ETAPA_ID });
    atualizarEtapaActionMock.mockReset().mockResolvedValue({ ok: true });
    liberarEtapaActionMock.mockReset().mockResolvedValue({ ok: true });
  });

  it("renderiza as 4 etapas na ordem", () => {
    // Arrange / Act
    render(
      <CicloVidaPanel jazidaId={JAZIDA_ID} etapas={[]} evidencias={[]} isAdmin={false} />
    );

    // Assert
    expect(screen.getByText(/Etapa 1/)).toBeInTheDocument();
    expect(screen.getByText(/Etapa 2/)).toBeInTheDocument();
    expect(screen.getByText(/Etapa 3/)).toBeInTheDocument();
    expect(screen.getByText(/Etapa 4/)).toBeInTheDocument();
  });

  it("mostra 'não iniciada' e botão de iniciar quando a etapa não tem linha", () => {
    // Arrange / Act
    render(
      <CicloVidaPanel jazidaId={JAZIDA_ID} etapas={[]} evidencias={[]} isAdmin={false} />
    );

    // Assert
    expect(screen.getAllByText("Não iniciada")).toHaveLength(4);
    expect(screen.getAllByTestId(/iniciar-etapa-/)).toHaveLength(4);
  });

  it("chama criarEtapaAction ao iniciar uma etapa", async () => {
    // Arrange
    render(
      <CicloVidaPanel jazidaId={JAZIDA_ID} etapas={[]} evidencias={[]} isAdmin={false} />
    );

    // Act
    fireEvent.click(screen.getByTestId("iniciar-etapa-etapa_1"));

    // Assert
    await waitFor(() =>
      expect(criarEtapaActionMock).toHaveBeenCalledWith(
        expect.objectContaining({ jazida_id: JAZIDA_ID, etapa: "etapa_1" })
      )
    );
  });

  it("mostra resumo do checklist para etapa com linha", () => {
    // Arrange / Act
    render(
      <CicloVidaPanel
        jazidaId={JAZIDA_ID}
        etapas={[etapaRow()]}
        evidencias={[{ item_key: "coordenadas", status: "ok" } as EvidenciaStatusRow]}
        isAdmin={false}
      />
    );

    // Assert — Etapa 1 tem 11 requisitos, alguns sem vínculo (verificação manual)
    expect(screen.getByTestId("checklist-resumo-etapa_1")).toHaveTextContent(/atendido/i);
  });

  it("não mostra botão Liberar para não-admin", () => {
    // Arrange / Act
    render(
      <CicloVidaPanel jazidaId={JAZIDA_ID} etapas={[etapaRow()]} evidencias={[]} isAdmin={false} />
    );

    // Assert
    expect(screen.queryByTestId("liberar-etapa_1")).not.toBeInTheDocument();
  });

  it("mostra botão Liberar para admin em etapa não liberada", () => {
    // Arrange / Act
    render(
      <CicloVidaPanel jazidaId={JAZIDA_ID} etapas={[etapaRow()]} evidencias={[]} isAdmin={true} />
    );

    // Assert
    expect(screen.getByTestId("liberar-etapa_1")).toBeInTheDocument();
  });

  it("chama liberarEtapaAction ao clicar Liberar", async () => {
    // Arrange
    render(
      <CicloVidaPanel jazidaId={JAZIDA_ID} etapas={[etapaRow()]} evidencias={[]} isAdmin={true} />
    );

    // Act
    fireEvent.click(screen.getByTestId("liberar-etapa_1"));

    // Assert
    await waitFor(() =>
      expect(liberarEtapaActionMock).toHaveBeenCalledWith(ETAPA_ID, JAZIDA_ID)
    );
  });

  it("etapa liberada não mostra botão Liberar mesmo para admin", () => {
    // Arrange / Act
    render(
      <CicloVidaPanel
        jazidaId={JAZIDA_ID}
        etapas={[etapaRow({ liberado_por: "user-x", liberada_em: "2026-09-07T00:00:00Z" })]}
        evidencias={[]}
        isAdmin={true}
      />
    );

    // Assert
    expect(screen.queryByTestId("liberar-etapa_1")).not.toBeInTheDocument();
    expect(screen.getByText(/Liberada/i)).toBeInTheDocument();
  });
});

describe("CicloVidaPanel — papel leitor (T-214 D2)", () => {
  it("leitor ve as etapas mas nao inicia, edita nem libera", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <CicloVidaPanel
          jazidaId={JAZIDA_ID}
          etapas={[etapaRow({ etapa: "etapa_2" })]}
          evidencias={[]}
          isAdmin
        />
      </PodeEscreverProvider>,
    );
    expect(screen.getByText(/Etapa 1/)).toBeInTheDocument();
    expect(screen.queryByTestId("iniciar-etapa-etapa_1")).toBeNull();
    expect(screen.queryByTestId("liberar-etapa_2")).toBeNull();
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
  });
});
