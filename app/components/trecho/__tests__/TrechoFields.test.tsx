import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TrechoFields, type RegisterFieldFn } from "../TrechoFields";

/**
 * Cobertura mínima do `TrechoFields` (gap pré-existente) — foco na prop nova
 * `onCoordenadasResolved` (colar link do Google Maps, frente 2026-09-07),
 * não em re-testar os 8 campos já exercitados indiretamente pelos 5 forms
 * que usam este componente.
 */

const registerMock: RegisterFieldFn = (name) => ({ name });

function baseProps() {
  return {
    register: registerMock,
    errors: {},
    sentidoValue: "crescente",
    pistaValue: "principal",
    faixaValue: "a",
    onSentidoChange: vi.fn(),
    onPistaChange: vi.fn(),
    onFaixaChange: vi.fn(),
  };
}

describe("TrechoFields — onCoordenadasResolved", () => {
  it("não renderiza MapsLinkInput quando a prop não é passada", () => {
    render(<TrechoFields {...baseProps()} />);
    expect(screen.queryByTestId("maps-link-input")).toBeNull();
  });

  it("renderiza MapsLinkInput quando a prop é passada, e repassa lat/lng resolvidos", async () => {
    const onCoordenadasResolved = vi.fn();
    render(<TrechoFields {...baseProps()} onCoordenadasResolved={onCoordenadasResolved} />);

    const input = screen.getByTestId("maps-link-input-field");
    fireEvent.change(input, {
      target: { value: "https://www.google.com/maps/@-23.5,-46.6,15z" },
    });
    fireEvent.blur(input);

    await waitFor(() =>
      expect(onCoordenadasResolved).toHaveBeenCalledWith(-23.5, -46.6)
    );
  });
});
