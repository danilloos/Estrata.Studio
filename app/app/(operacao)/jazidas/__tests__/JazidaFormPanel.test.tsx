import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { JazidaFormPanel } from "../JazidaFormPanel";

/**
 * Cobertura mínima do `JazidaFormPanel` (gap pré-existente) — foco no
 * `MapsLinkInput` (colar link do Google Maps, frente 2026-09-07) preenchendo
 * os campos de latitude/longitude controlados por `useState`.
 */

const criarJazidaAction = vi.fn();
const salvarJazidaAction = vi.fn();

vi.mock("../actions", () => ({
  criarJazidaAction: (...args: unknown[]) => criarJazidaAction(...args),
  salvarJazidaAction: (...args: unknown[]) => salvarJazidaAction(...args),
}));

vi.mock("@/lib/hooks/useGeoCaptura", () => ({
  useGeoCaptura: () => async () => null,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

beforeEach(() => {
  criarJazidaAction.mockReset();
  salvarJazidaAction.mockReset();
});

describe("JazidaFormPanel — MapsLinkInput", () => {
  it("resolve link e preenche latitude/longitude", async () => {
    render(<JazidaFormPanel fornecedores={[]} mode="create" />);
    // T-165 f2: gatilho virou pílula ("+ Nova jazida").
    fireEvent.click(screen.getByRole("button", { name: /Nova jazida/ }));

    const mapsInput = screen.getByTestId("maps-link-input-field");
    fireEvent.change(mapsInput, {
      target: { value: "https://www.google.com/maps/@-19.9,-43.9,15z" },
    });
    fireEvent.blur(mapsInput);

    await waitFor(() => {
      expect(screen.getByTestId("jazida-latitude")).toHaveValue(-19.9);
      expect(screen.getByTestId("jazida-longitude")).toHaveValue(-43.9);
    });
  });
});
