import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { JazidasDashboardPanel } from "../JazidasDashboardPanel";
import type { JazidaDashboardRow } from "@/lib/jazida_ciclo/schema";

vi.mock("maplibre-gl", () => ({
  default: {
    Map: class {
      addControl() {}
      remove() {}
    },
    Marker: class {
      setLngLat() { return this; }
      setPopup() { return this; }
      addTo() { return this; }
      remove() {}
    },
    Popup: class {
      setHTML() { return this; }
    },
    NavigationControl: class {},
  },
}));

/**
 * T-124 — dashboard gerencial: mapa colorido + KPIs + tabela decisória +
 * filtros (etapa, conclusão, município, rodovia).
 */

function row(overrides: Partial<JazidaDashboardRow> = {}): JazidaDashboardRow {
  return {
    id: "j1",
    codigo: "J-1",
    nome_curto: "Jazida 1",
    municipio: "Betim",
    uf: "MG",
    rodovia: "BR-381",
    latitude: -19.9,
    longitude: -44.1,
    etapa_atual: "etapa_2",
    nota: 4.0,
    conclusao_viabilidade: "viavel",
    status_tecnico: "apta_para_pavimento",
    acao_recomendada: "liberar_estudo_pavimento",
    ...overrides,
  };
}

describe("T-124 JazidasDashboardPanel", () => {
  it("mostra KPIs com contagem por conclusão", () => {
    render(
      <JazidasDashboardPanel
        jazidas={[row({ id: "a" }), row({ id: "b", conclusao_viabilidade: "inviavel" })]}
      />
    );
    expect(screen.getByTestId("kpi-viavel")).toHaveTextContent("1");
    expect(screen.getByTestId("kpi-inviavel")).toHaveTextContent("1");
    expect(screen.getByTestId("kpi-sem_analise")).toHaveTextContent("0");
  });

  it("lista a tabela decisória com ação recomendada", () => {
    render(<JazidasDashboardPanel jazidas={[row()]} />);
    expect(screen.getByText("J-1")).toBeInTheDocument();
    expect(screen.getByText(/Liberar estudo/i)).toBeInTheDocument();
  });

  it("filtra a tabela por município digitado", () => {
    render(
      <JazidasDashboardPanel
        jazidas={[row({ id: "a", municipio: "Betim" }), row({ id: "b", codigo: "J-2", municipio: "Contagem" })]}
      />
    );
    fireEvent.change(screen.getByTestId("filtro-municipio"), { target: { value: "beti" } });
    expect(screen.getByText("J-1")).toBeInTheDocument();
    expect(screen.queryByText("J-2")).not.toBeInTheDocument();
  });

  it("filtra por conclusão via select", () => {
    render(
      <JazidasDashboardPanel
        jazidas={[
          row({ id: "a", conclusao_viabilidade: "viavel" }),
          row({ id: "b", codigo: "J-2", conclusao_viabilidade: null }),
        ]}
      />
    );
    fireEvent.change(screen.getByTestId("filtro-conclusao"), { target: { value: "sem_analise" } });
    expect(screen.getByText("J-2")).toBeInTheDocument();
    expect(screen.queryByText("J-1")).not.toBeInTheDocument();
  });

  it("mostra estado vazio quando a tabela filtrada não tem linhas", () => {
    render(<JazidasDashboardPanel jazidas={[row({ municipio: "Betim" })]} />);
    fireEvent.change(screen.getByTestId("filtro-municipio"), { target: { value: "inexistente" } });
    expect(screen.getByText(/Nenhuma jazida encontrada/i)).toBeInTheDocument();
  });
});
