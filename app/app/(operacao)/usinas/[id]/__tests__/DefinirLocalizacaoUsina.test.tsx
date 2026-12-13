import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ acao: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("@/lib/usina/actions", () => ({ definirLocalizacaoUsinaAction: h.acao }));
vi.mock("@/components/mapas/MapsLinkInput", () => ({
  MapsLinkInput: ({ onResolved }: { onResolved: (lat: number, lng: number) => void }) => (
    <button type="button" onClick={() => onResolved(-12.971234, -38.501234)}>Colar link</button>
  ),
}));

import { DefinirLocalizacaoUsina } from "../DefinirLocalizacaoUsina";

beforeEach(() => {
  vi.clearAllMocks();
  h.acao.mockResolvedValue({ ok: true, id: "u-1" });
});

describe("DefinirLocalizacaoUsina (T-250 4b-d)", () => {
  it("sem coordenada: avisa e oferece 'Definir localização'", () => {
    render(<DefinirLocalizacaoUsina usinaId="u-1" latitude={null} longitude={null} />);
    expect(screen.getByTestId("usina-localizacao")).toHaveTextContent(/sem coordenada/i);
    expect(screen.getByRole("button", { name: "Definir localização" })).toBeInTheDocument();
  });

  it("com coordenada: mostra e permite trocar", () => {
    render(<DefinirLocalizacaoUsina usinaId="u-1" latitude={-12.97} longitude={-38.5} />);
    expect(screen.getByTestId("usina-localizacao")).toHaveTextContent("-12.970000, -38.500000");
    expect(screen.getByRole("button", { name: "Trocar localização" })).toBeInTheDocument();
  });

  it("link do Google Maps preenche lat/lng e Salvar grava (sem <form>)", async () => {
    const { container } = render(<DefinirLocalizacaoUsina usinaId="u-1" latitude={null} longitude={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Definir localização" }));
    expect(container.querySelector("form")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Colar link" }));
    expect(screen.getByLabelText("Latitude")).toHaveValue("-12.971234");
    expect(screen.getByLabelText("Longitude")).toHaveValue("-38.501234");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Salvar" })); });
    expect(h.acao).toHaveBeenCalledWith("u-1", "-12.971234", "-38.501234");
    expect(h.refresh).toHaveBeenCalled();
  });

  it("digitado fora da faixa: Salvar desligado e aviso; erro da action aparece", async () => {
    render(<DefinirLocalizacaoUsina usinaId="u-1" latitude={null} longitude={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Definir localização" }));
    fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "95" } });
    fireEvent.change(screen.getByLabelText("Longitude"), { target: { value: "-38,5" } });
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    expect(screen.getByText(/latitude de -90 a 90/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "-12,97" } });
    h.acao.mockResolvedValue({ ok: false, error: "Sem acesso." });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Salvar" })); });
    expect(screen.getByRole("alert")).toHaveTextContent("Sem acesso.");
  });
});
