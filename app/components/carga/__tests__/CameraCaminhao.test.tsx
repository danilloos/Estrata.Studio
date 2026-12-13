import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CameraCaminhao } from "../CameraCaminhao";

/** O projeto não tem user-event: clique com fireEvent dentro de act (efeitos assíncronos). */
const userEvent = { setup: () => ({ click: async (el: Element) => { await act(async () => { fireEvent.click(el); }); } }) };

function comCamera(getUserMedia: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
}
afterEach(() => {
  Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
  vi.restoreAllMocks();
});

describe("CameraCaminhao (DECISÃO-81: câmera ao vivo, sem galeria)", () => {
  it("abre a câmera TRASEIRA em tela cheia (portal no body) e para a câmera ao cancelar", async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }));
    comCamera(getUserMedia);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const user = userEvent.setup();
    const { container } = render(<CameraCaminhao foto={null} onCapturada={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: /foto do caminhão/i }));
    const dialogo = await screen.findByRole("dialog", { name: /foto do caminhão/i });
    expect(container.contains(dialogo)).toBe(false);
    expect(document.body.contains(dialogo)).toBe(true);
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({
      audio: false, video: expect.objectContaining({ facingMode: { ideal: "environment" } }),
    }));
    expect(screen.queryByLabelText(/galeria/i)).toBeNull();
    await user.click(screen.getByRole("button", { name: /cancelar/i }));
    expect(stop).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("4b-c: câmera que chega DEPOIS de Cancelar é desligada na hora", async () => {
    const stop = vi.fn();
    let entregar: (s: unknown) => void = () => undefined;
    const getUserMedia = vi.fn(() => new Promise((r) => { entregar = r; }));
    comCamera(getUserMedia);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const user = userEvent.setup();
    render(<CameraCaminhao foto={null} onCapturada={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: /foto do caminhão/i }));
    await user.click(screen.getByRole("button", { name: /cancelar/i }));
    await act(async () => { entregar({ getTracks: () => [{ stop }] }); });
    expect(stop).toHaveBeenCalled();
  });

  it("4b-c: câmera que chega depois de DESMONTAR é desligada", async () => {
    const stop = vi.fn();
    let entregar: (s: unknown) => void = () => undefined;
    comCamera(vi.fn(() => new Promise((r) => { entregar = r; })));
    const user = userEvent.setup();
    const { unmount } = render(<CameraCaminhao foto={null} onCapturada={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: /foto do caminhão/i }));
    unmount();
    await act(async () => { entregar({ getTracks: () => [{ stop }] }); });
    expect(stop).toHaveBeenCalled();
  });

  it("câmera negada: pede para liberar e oferece Tentar de novo", async () => {
    const getUserMedia = vi.fn().mockRejectedValueOnce(new DOMException("x", "NotAllowedError"))
      .mockResolvedValueOnce({ getTracks: () => [] });
    comCamera(getUserMedia);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const user = userEvent.setup();
    render(<CameraCaminhao foto={null} onCapturada={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: /foto do caminhão/i }));
    expect(await screen.findByText(/libere a câmera/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /tentar de novo/i }));
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
  });

  it("navegador sem getUserMedia: cai na câmera do sistema (input capture=environment)", () => {
    render(<CameraCaminhao foto={null} onCapturada={vi.fn()} />);
    const input = screen.getByTestId("camera-caminhao-sistema");
    expect(input).toHaveAttribute("capture", "environment");
    expect(input).toHaveAttribute("accept", "image/*");
  });

  it("com foto capturada mostra a prévia e 'Tirar de novo'", () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
    const foto = { file: new File(["x"], "c.jpg", { type: "image/jpeg" }), capturadaEm: new Date() };
    render(<CameraCaminhao foto={foto} onCapturada={vi.fn()} />);
    expect(screen.getByAltText(/foto do caminhão/i)).toHaveAttribute("src", "blob:x");
    expect(screen.getByText(/tirar de novo/i)).toBeInTheDocument();
  });
});
