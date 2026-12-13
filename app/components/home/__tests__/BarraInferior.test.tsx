import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { BarraInferior } from "../BarraInferior";
import type { HomeAlerta } from "@/lib/home/schema";

/**
 * T-153 — barra delgada sob o mapa, sucede `AlertasSidebar` + o card de
 * tarefas que viviam na coluna lateral de 320px.
 */

function alerta(overrides: Partial<HomeAlerta> = {}): HomeAlerta {
  return {
    id: "a1",
    origem: "pilha",
    titulo: "Pilha RAP-03 acima do limite",
    motivo: "Contaminação orgânica",
    tone: "danger",
    href: "/rap/a1",
    latitude: -23.5,
    longitude: -46.6,
    ...overrides,
  };
}

describe("T-153 BarraInferior", () => {
  it("mostra contagem de tarefas ativas com link pro kanban", () => {
    // Arrange / Act
    render(<BarraInferior tarefasAtivas={3} alertas={[]} />);

    // Assert
    expect(screen.getByTestId("home-card-tarefas")).toHaveAttribute("href", "/minhas-tarefas");
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("mostra estado vazio quando não há alertas", () => {
    render(<BarraInferior tarefasAtivas={0} alertas={[]} />);
    expect(screen.getByText("Sem alertas ativos.")).toBeInTheDocument();
  });

  it("lista alertas como chips com link pro detalhe", () => {
    render(<BarraInferior tarefasAtivas={0} alertas={[alerta()]} />);
    expect(screen.getByText("Pilha RAP-03 acima do limite")).toHaveAttribute(
      "href",
      "/rap/a1"
    );
  });

  it("mostra botão localizar só quando o alerta tem coordenada", () => {
    // Arrange
    const comGeo = alerta({ id: "g1", titulo: "Com geo" });
    const semGeo = alerta({ id: "s1", titulo: "Sem geo", latitude: null, longitude: null });

    // Act
    render(<BarraInferior tarefasAtivas={0} alertas={[comGeo, semGeo]} onLocalizar={vi.fn()} />);

    // Assert
    expect(screen.getByLabelText("Localizar Com geo no mapa")).toBeInTheDocument();
    expect(screen.queryByLabelText("Localizar Sem geo no mapa")).not.toBeInTheDocument();
  });

  it("chama onLocalizar com o alerta clicado, sem navegar", () => {
    // Arrange
    const onLocalizar = vi.fn();
    render(<BarraInferior tarefasAtivas={0} alertas={[alerta()]} onLocalizar={onLocalizar} />);

    // Act
    fireEvent.click(screen.getByLabelText(/Localizar/));

    // Assert
    expect(onLocalizar).toHaveBeenCalledWith(alerta());
  });
});
