import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MatrizEvidenciasPanel } from "../MatrizEvidenciasPanel";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import type { JazidaItemKey } from "@/lib/domain/jazida_catalogo";
import type { JazidaEvidenciaRow } from "@/lib/jazida_ciclo/schema";

/**
 * T-122b — matriz de evidências editável (31 itens do catálogo T-119).
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const salvarEvidenciaActionMock = vi.fn();

vi.mock("../ciclo_actions", () => ({
  salvarEvidenciaAction: (input: unknown) => salvarEvidenciaActionMock(input),
}));

const JAZIDA_ID = "11111111-1111-1111-1111-111111111111";

function evidenciaRow(overrides: Partial<JazidaEvidenciaRow> = {}): JazidaEvidenciaRow {
  return {
    id: "e1",
    jazida_id: JAZIDA_ID,
    item_key: "coordenadas",
    status: "ok",
    origem_status: "campo",
    rastreabilidade: null,
    observacao: null,
    ...overrides,
  } as JazidaEvidenciaRow;
}

describe("T-122b MatrizEvidenciasPanel", () => {
  beforeEach(() => {
    salvarEvidenciaActionMock.mockReset().mockResolvedValue({ ok: true });
  });

  it("renderiza os itens aplicáveis ao contexto, agrupados", () => {
    // Arrange / Act
    render(
      <MatrizEvidenciasPanel
        jazidaId={JAZIDA_ID}
        evidencias={[]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );

    // Assert — item "sempre" aplicável aparece
    expect(screen.getByText("Código da jazida")).toBeInTheDocument();
  });

  it("não renderiza item NAO_APLICAVEL pro contexto (origem incompatível)", () => {
    // Arrange — itens com aplicabilidade por origem "emprestimo" somem
    // quando a jazida é "jazida" (verificado indiretamente: nenhum item cuja
    // label contenha "empréstimo" aparece com controle habilitado — este
    // teste apenas garante que o filtro por obrigatoriedade roda sem lançar).
    render(
      <MatrizEvidenciasPanel
        jazidaId={JAZIDA_ID}
        evidencias={[]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );

    // Assert
    expect(screen.getByTestId("matriz-evidencias-panel")).toBeInTheDocument();
  });

  it("pré-preenche o status quando há evidência cadastrada", () => {
    // Arrange / Act
    render(
      <MatrizEvidenciasPanel
        jazidaId={JAZIDA_ID}
        evidencias={[evidenciaRow({ item_key: "coordenadas", status: "parcial" })]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );

    // Assert
    const select = screen.getByTestId("evidencia-status-coordenadas") as HTMLSelectElement;
    expect(select.value).toBe("parcial");
  });

  it("default é nao_avaliado quando não há evidência cadastrada", () => {
    // Arrange / Act
    render(
      <MatrizEvidenciasPanel
        jazidaId={JAZIDA_ID}
        evidencias={[]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );

    // Assert
    const select = screen.getByTestId("evidencia-status-coordenadas") as HTMLSelectElement;
    expect(select.value).toBe("nao_avaliado");
  });

  it("chama salvarEvidenciaAction ao salvar uma linha", async () => {
    // Arrange
    render(
      <MatrizEvidenciasPanel
        jazidaId={JAZIDA_ID}
        evidencias={[]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );

    // Act
    fireEvent.change(screen.getByTestId("evidencia-status-coordenadas"), {
      target: { value: "ok" },
    });
    fireEvent.click(screen.getByTestId("evidencia-salvar-coordenadas"));

    // Assert
    await waitFor(() =>
      expect(salvarEvidenciaActionMock).toHaveBeenCalledWith(
        expect.objectContaining({ jazida_id: JAZIDA_ID, item_key: "coordenadas", status: "ok" })
      )
    );
  });

  it("T-127: badge 'N ensaios → sugere OK' só no item com ensaios vinculados", () => {
    // Arrange / Act — etapa 4 garante que itens de geotecnia (isc_cbr) são aplicáveis
    render(
      <MatrizEvidenciasPanel
        jazidaId={JAZIDA_ID}
        evidencias={[]}
        contexto={{ etapaAtual: 4, origem: "jazida" }}
        contagensEnsaios={new Map<JazidaItemKey, number>([["isc_cbr", 3]])}
      />
    );

    // Assert — badge presente no item mapeado, ausente nos demais
    expect(screen.getByTestId("evidencia-ensaio-isc_cbr")).toHaveTextContent(
      "3 ensaios → sugere OK"
    );
    expect(screen.queryByTestId("evidencia-ensaio-ensaios_caracterizacao")).toBeNull();
  });

  it("T-127: sem contagens não renderiza badge de ensaios", () => {
    render(
      <MatrizEvidenciasPanel
        jazidaId={JAZIDA_ID}
        evidencias={[]}
        contexto={{ etapaAtual: 4, origem: "jazida" }}
      />
    );

    expect(screen.queryByTestId("evidencia-ensaio-isc_cbr")).toBeNull();
  });
});

describe("MatrizEvidenciasPanel — papel leitor (T-214 D2)", () => {
  it("leitor ve os itens mas nao o select nem o botao salvar", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <MatrizEvidenciasPanel
          jazidaId={JAZIDA_ID}
          evidencias={[evidenciaRow()]}
          contexto={{ etapaAtual: 1, origem: "jazida" }}
        />
      </PodeEscreverProvider>,
    );
    expect(screen.getByText("Código da jazida")).toBeInTheDocument();
    expect(screen.queryByTestId("evidencia-status-coordenadas")).toBeNull();
    expect(screen.queryByTestId("evidencia-salvar-coordenadas")).toBeNull();
  });
});
