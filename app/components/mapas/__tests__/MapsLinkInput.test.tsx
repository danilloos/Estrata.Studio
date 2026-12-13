import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MapsLinkInput } from "../MapsLinkInput";

/**
 * MapsLinkInput — extraído do ObraFormPanel (T-111/coordenadas), agora
 * compartilhado por todos os forms com lat/lng.
 */

const onResolved = vi.fn();
const fetchMock = vi.fn();

beforeEach(() => {
  onResolved.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("MapsLinkInput", () => {
  it("link direto (@lat,lng) resolve local, sem chamar fetch", async () => {
    render(<MapsLinkInput onResolved={onResolved} />);
    const input = screen.getByTestId("maps-link-input-field");

    fireEvent.change(input, {
      target: { value: "https://www.google.com/maps/@-23.55,-46.63,15z" },
    });
    fireEvent.blur(input);

    await waitFor(() => expect(onResolved).toHaveBeenCalledWith(-23.55, -46.63));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("link curto (maps.app.goo.gl) chama o resolver server-side", async () => {
    fetchMock.mockResolvedValue({
      json: async () => ({ ok: true, latitude: -23.5, longitude: -46.6 }),
    });
    render(<MapsLinkInput onResolved={onResolved} />);
    const input = screen.getByTestId("maps-link-input-field");

    fireEvent.change(input, { target: { value: "https://maps.app.goo.gl/abc123" } });
    fireEvent.blur(input);

    await waitFor(() => expect(onResolved).toHaveBeenCalledWith(-23.5, -46.6));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/mapas/resolver-coordenadas",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("mostra 'Capturando coordenadas…' enquanto resolve", async () => {
    let resolveFetch!: (v: unknown) => void;
    fetchMock.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      })
    );
    render(<MapsLinkInput onResolved={onResolved} />);
    const input = screen.getByTestId("maps-link-input-field");

    fireEvent.change(input, { target: { value: "https://maps.app.goo.gl/abc123" } });
    fireEvent.blur(input);

    expect(await screen.findByTestId("maps-link-input-resolvendo")).toBeInTheDocument();
    resolveFetch({ json: async () => ({ ok: true, latitude: 1, longitude: 2 }) });
    await waitFor(() =>
      expect(screen.queryByTestId("maps-link-input-resolvendo")).toBeNull()
    );
  });

  it("host não-Google mostra erro sem chamar fetch nem onResolved", async () => {
    render(<MapsLinkInput onResolved={onResolved} />);
    const input = screen.getByTestId("maps-link-input-field");

    fireEvent.change(input, { target: { value: "https://bing.com/maps/foo" } });
    fireEvent.blur(input);

    expect(await screen.findByTestId("maps-link-input-erro")).toHaveTextContent(
      /Cole um link do Google Maps/
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onResolved).not.toHaveBeenCalled();
  });

  it("erro do resolver server-side aparece na tela", async () => {
    fetchMock.mockResolvedValue({
      json: async () => ({ ok: false, erro: "Não achamos coordenadas nesse link." }),
    });
    render(<MapsLinkInput onResolved={onResolved} />);
    const input = screen.getByTestId("maps-link-input-field");

    fireEvent.change(input, { target: { value: "https://maps.app.goo.gl/xyz" } });
    fireEvent.blur(input);

    expect(await screen.findByTestId("maps-link-input-erro")).toHaveTextContent(
      "Não achamos coordenadas nesse link."
    );
    expect(onResolved).not.toHaveBeenCalled();
  });

  it("falha de rede mostra erro genérico", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    render(<MapsLinkInput onResolved={onResolved} />);
    const input = screen.getByTestId("maps-link-input-field");

    fireEvent.change(input, { target: { value: "https://maps.app.goo.gl/xyz" } });
    fireEvent.blur(input);

    expect(await screen.findByTestId("maps-link-input-erro")).toHaveTextContent(
      "Falha ao resolver o link. Tente novamente."
    );
  });

  it("campo vazio não faz nada (sem erro, sem fetch)", async () => {
    render(<MapsLinkInput onResolved={onResolved} />);
    const input = screen.getByTestId("maps-link-input-field");
    fireEvent.blur(input);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("maps-link-input-erro")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("paste dispara a mesma resolução que blur", async () => {
    render(<MapsLinkInput onResolved={onResolved} />);
    const input = screen.getByTestId("maps-link-input-field");

    fireEvent.paste(input, {
      clipboardData: { getData: () => "https://www.google.com/maps/@-10,-20,15z" },
    });

    await waitFor(() => expect(onResolved).toHaveBeenCalledWith(-10, -20));
  });

  it("label customizável via prop", () => {
    render(<MapsLinkInput onResolved={onResolved} label="Cole o link daqui" />);
    expect(screen.getByText("Cole o link daqui")).toBeInTheDocument();
  });
});
