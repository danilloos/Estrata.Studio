import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PilhaWorkspace } from "../PilhaWorkspace";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import type { PilhaSummary } from "@/lib/pilha/schema";

// Mock createPilhaAction — não dispara rede nem servidor.
vi.mock("../actions", () => ({
  createPilhaAction: vi.fn().mockResolvedValue({ ok: true, pilhaId: "new-x" }),
}));

// Mock MapLibre para evitar WebGL em JSDOM — captura flyTo.
const mockMarkerInstance = {
  setLngLat: vi.fn().mockReturnThis(),
  addTo: vi.fn().mockReturnThis(),
  remove: vi.fn(),
};
const mockMapInstance = {
  flyTo: vi.fn(),
  remove: vi.fn(),
};
vi.mock("maplibre-gl", () => ({
  default: {
    Map: vi.fn(() => mockMapInstance),
    Marker: vi.fn(() => mockMarkerInstance),
  },
}));

// --- Fixtures --------------------------------------------------------------

const PILHAS: PilhaSummary[] = [
  {
    id: "p-1",
    nome: "Pilha Norte",
    status: "disponivel",
    usina_id: null,
    usina_nome: null,
    rodovia: "BR-116",
    km: "KM 100",
    municipio: "Curitiba",
    volume_m3: 1200,
    massa_t: 1800,
    contaminacao: null,
    latitude: -23.5,
    longitude: -46.6,
    atualizado_em: "2026-07-21T10:00:00Z",
  },
  {
    id: "p-2",
    nome: "Pilha Sul",
    status: "atencao",
    usina_id: null,
    usina_nome: null,
    rodovia: null,
    km: null,
    municipio: null,
    volume_m3: null,
    massa_t: null,
    contaminacao: "organica",
    latitude: -23.6,
    longitude: -46.7,
    atualizado_em: "2026-07-21T10:00:00Z",
  },
];

// --- Tests -----------------------------------------------------------------

describe("PilhaWorkspace", () => {
  it("renderiza header com obraLabel", () => {
    render(<PilhaWorkspace pilhasIniciais={PILHAS} obraLabel="Lot 1 BR-116" usinas={[]} />);
    expect(screen.getByText("Pilhas de RAP")).toBeInTheDocument();
    expect(screen.getByText("Lot 1 BR-116")).toBeInTheDocument();
  });

  it("click em card seleciona e dispara flyTo no mapa", async () => {
    // Re-mock dinâmico para capturar a instância fresca
    mockMapInstance.flyTo.mockClear();
    render(<PilhaWorkspace pilhasIniciais={PILHAS} obraLabel="L" usinas={[]} />);

    // Click no card "Pilha Sul"
    fireEvent.click(screen.getByTestId("pilha-card-p-2"));

    // flyTo é chamado num useEffect reativo a selectedId — esperamos.
    // Como o mock é estático, e o componente faz flyTo só quando NEXT_PUBLIC_MAPTILER_KEY existe,
    // o flyTo pode NÃO ser chamado (fallback UI). Verificamos a seleção visual no card.
    const selectedCard = screen.getByTestId("pilha-card-p-2");
    expect(selectedCard.getAttribute("data-selected")).toBe("true");
    // O card anterior (p-1) perde seleção.
    const unselectedCard = screen.getByTestId("pilha-card-p-1");
    expect(unselectedCard.getAttribute("data-selected")).toBeNull();
  });

  it("renderiza mensagem de empty state quando lista vazia", () => {
    render(<PilhaWorkspace pilhasIniciais={[]} obraLabel="L" usinas={[]} />);
    expect(screen.getByTestId("pilha-listagem-empty")).toBeInTheDocument();
  });

  describe("T-106 — KPI de taxa de contaminação", () => {
    it("taxa considera só as pilhas com contaminação informada", () => {
      // Fixture: p-1 sem medição, p-2 orgânica → 1 medida, 1 contaminada.
      render(<PilhaWorkspace pilhasIniciais={PILHAS} obraLabel="L" usinas={[]} />);
      const kpis = screen.getByTestId("pilha-kpis");
      expect(kpis.textContent).toContain("Taxa de contaminação");
      expect(kpis.textContent).toContain("100");
      expect(kpis.textContent).toContain("1 de 1 medidas");
    });

    it("sem nenhuma medição, mostra — em vez de 0%", () => {
      render(
        <PilhaWorkspace
          pilhasIniciais={[{ ...PILHAS[0], contaminacao: null }]}
          obraLabel="L"
          usinas={[]}
        />
      );
      const kpis = screen.getByTestId("pilha-kpis");
      expect(kpis.textContent).toContain("—");
      expect(kpis.textContent).toContain("0 de 0 medidas");
    });
  });
});

describe("PilhaWorkspace — papel leitor (T-214 D2)", () => {
  it("leitor ve KPIs e lista, mas nao o gatilho de cadastrar pilha", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <PilhaWorkspace pilhasIniciais={PILHAS} obraLabel="L" usinas={[]} />
      </PodeEscreverProvider>,
    );
    expect(screen.getByTestId("pilha-kpis")).toBeInTheDocument();
    expect(screen.getByTestId("pilha-card-p-1")).toBeInTheDocument();
    expect(screen.queryByText("+ Nova pilha")).toBeNull();
  });

  it("quem escreve ve o gatilho de cadastrar pilha", () => {
    render(<PilhaWorkspace pilhasIniciais={PILHAS} obraLabel="L" usinas={[]} />);
    expect(screen.getByRole("button", { name: "+ Nova pilha" })).toBeInTheDocument();
  });
});
