import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { FichaCampoEtapa1Panel } from "../FichaCampoEtapa1Panel";
import { AVISO_GPS_CHAVE } from "@/lib/lgpd/termos";

/**
 * T-125 — ficha de campo Etapa 1 (mobile-first): dados do ponto + GPS +
 * camada + restrições ambientais, com fallback offline.
 */

const criarFichaCampoActionMock = vi.fn();
const enqueueOfflineOpMock = vi.fn();
const isOfflineMock = vi.fn();

vi.mock("../ficha_campo_actions", () => ({
  criarFichaCampoAction: (input: unknown) => criarFichaCampoActionMock(input),
}));

vi.mock("@/lib/offline/submit", () => ({
  enqueueOfflineOp: (op: unknown) => enqueueOfflineOpMock(op),
  isOffline: () => isOfflineMock(),
  isNetworkError: () => false,
}));

vi.mock("@/lib/hooks/useGeoCaptura", () => ({
  useGeoCaptura: () => async () => ({ lat: -19.91, lng: -44.11 }),
}));

const JAZIDA_ID = "11111111-1111-1111-1111-111111111111";

describe("T-125 FichaCampoEtapa1Panel", () => {
  beforeEach(() => {
    // aviso de localização já visto no aparelho (T-268); o texto é testado em legal.test.tsx
    window.localStorage.setItem(AVISO_GPS_CHAVE, "1");
    criarFichaCampoActionMock.mockReset().mockResolvedValue({ ok: true, id: "ponto-1" });
    enqueueOfflineOpMock.mockReset().mockResolvedValue(true);
    isOfflineMock.mockReset().mockReturnValue(false);
  });

  it("renderiza os campos essenciais e os 6 toggles ambientais", () => {
    render(<FichaCampoEtapa1Panel jazidaId={JAZIDA_ID} />);
    expect(screen.getByTestId("ficha-codigo")).toBeInTheDocument();
    expect(screen.getByTestId("ficha-data-coleta")).toBeInTheDocument();
    expect(screen.getByTestId("ambiental-anexo_1")).toBeInTheDocument();
    expect(screen.getByTestId("ambiental-anexo_3")).toBeInTheDocument();
    expect(screen.getByTestId("ambiental-anexo_5")).toBeInTheDocument();
    expect(screen.getByTestId("ambiental-ambiental_app")).toBeInTheDocument();
    expect(screen.getByTestId("ambiental-ambiental_cavernas")).toBeInTheDocument();
    expect(screen.getByTestId("ambiental-ambiental_corpos_agua")).toBeInTheDocument();
  });

  it("botão 'usar GPS atual' preenche latitude/longitude", async () => {
    // Arrange
    const getCurrentPosition = vi.fn((success: PositionCallback) =>
      success({ coords: { latitude: -20.1, longitude: -45.2 } } as GeolocationPosition)
    );
    Object.defineProperty(global.navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });
    render(<FichaCampoEtapa1Panel jazidaId={JAZIDA_ID} />);

    // Act
    fireEvent.click(screen.getByTestId("ficha-usar-gps"));

    // Assert
    await waitFor(() => {
      expect((screen.getByTestId("ficha-latitude") as HTMLInputElement).value).toBe("-20.1");
      expect((screen.getByTestId("ficha-longitude") as HTMLInputElement).value).toBe("-45.2");
    });
  });

  it("envia online: chama criarFichaCampoAction com payload completo, incluindo ambientais marcados", async () => {
    // Arrange
    render(<FichaCampoEtapa1Panel jazidaId={JAZIDA_ID} />);
    fireEvent.change(screen.getByTestId("ficha-codigo"), { target: { value: "PC-01" } });
    fireEvent.change(screen.getByTestId("ficha-data-coleta"), { target: { value: "2026-09-08" } });
    fireEvent.change(screen.getByTestId("ficha-latitude"), { target: { value: "-19.9" } });
    fireEvent.change(screen.getByTestId("ficha-longitude"), { target: { value: "-44.1" } });
    fireEvent.click(screen.getByTestId("ambiental-anexo_1"));

    // Act
    fireEvent.click(screen.getByTestId("ficha-enviar"));

    // Assert
    await waitFor(() =>
      expect(criarFichaCampoActionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          jazidaId: JAZIDA_ID,
          codigo: "PC-01",
          evidenciasAmbientais: expect.arrayContaining([{ itemKey: "anexo_1", status: "ok" }]),
        })
      )
    );
    expect(enqueueOfflineOpMock).not.toHaveBeenCalled();
  });

  it("offline: enfileira em vez de chamar a action", async () => {
    // Arrange
    isOfflineMock.mockReturnValue(true);
    render(<FichaCampoEtapa1Panel jazidaId={JAZIDA_ID} />);
    fireEvent.change(screen.getByTestId("ficha-codigo"), { target: { value: "PC-02" } });
    fireEvent.change(screen.getByTestId("ficha-data-coleta"), { target: { value: "2026-09-08" } });
    fireEvent.change(screen.getByTestId("ficha-latitude"), { target: { value: "-19.9" } });
    fireEvent.change(screen.getByTestId("ficha-longitude"), { target: { value: "-44.1" } });

    // Act
    fireEvent.click(screen.getByTestId("ficha-enviar"));

    // Assert
    await waitFor(() => expect(enqueueOfflineOpMock).toHaveBeenCalled());
    expect(criarFichaCampoActionMock).not.toHaveBeenCalled();
    expect(screen.getByText(/salvo offline/i)).toBeInTheDocument();
  });

  it("evidências ambientais não marcadas não entram no payload", async () => {
    // Arrange
    render(<FichaCampoEtapa1Panel jazidaId={JAZIDA_ID} />);
    fireEvent.change(screen.getByTestId("ficha-codigo"), { target: { value: "PC-03" } });
    fireEvent.change(screen.getByTestId("ficha-data-coleta"), { target: { value: "2026-09-08" } });
    fireEvent.change(screen.getByTestId("ficha-latitude"), { target: { value: "-19.9" } });
    fireEvent.change(screen.getByTestId("ficha-longitude"), { target: { value: "-44.1" } });

    // Act
    fireEvent.click(screen.getByTestId("ficha-enviar"));

    // Assert
    await waitFor(() =>
      expect(criarFichaCampoActionMock).toHaveBeenCalledWith(
        expect.objectContaining({ evidenciasAmbientais: [] })
      )
    );
  });
});
