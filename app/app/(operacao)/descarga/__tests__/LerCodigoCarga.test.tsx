import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { LerCodigoCarga } from "../LerCodigoCarga";

afterEach(() => {
  delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
});

describe("LerCodigoCarga (QR do ticket ou código digitado)", () => {
  it("confere o sinal (Luhn) ANTES de consultar: código com troca de um sinal não chama onCodigo", async () => {
    const onCodigo = vi.fn();

    render(<LerCodigoCarga onCodigo={onCodigo} />);
    fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T7" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
    expect(onCodigo).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/confira/i);
  });

  it("código válido digitado (minúsculo, sem hífen) sai formatado", async () => {
    const onCodigo = vi.fn();

    render(<LerCodigoCarga onCodigo={onCodigo} />);
    fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "k7m2q9t6" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
    expect(onCodigo).toHaveBeenCalledWith("K7M2-Q9T6");
  });

  it("sem leitor de QR no navegador: não oferece a câmera (digitar o código)", () => {
    render(<LerCodigoCarga onCodigo={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Ler QR/ })).toBeNull();
    expect(screen.getByText(/digite o código/i)).toBeInTheDocument();
  });

  it("6c: cancelar ANTES da câmera abrir desliga a câmera que chegar depois", async () => {
    (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = class { detect = async () => []; };
    const stop = vi.fn();
    let liberar: (s: unknown) => void = () => {};
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: () => new Promise((r) => { liberar = r; }) },
    });
    render(<LerCodigoCarga onCodigo={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Ler QR do ticket/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await act(async () => {
      liberar({ getTracks: () => [{ stop }] });
    });
    expect(stop).toHaveBeenCalled();
  });

  it("6c: duas leituras em voo chamam onCodigo uma vez só por abertura", async () => {
    vi.useFakeTimers();
    try {
      const resolvedores: ((v: { rawValue: string }[]) => void)[] = [];
      (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = class {
        detect = () => new Promise<{ rawValue: string }[]>((r) => resolvedores.push(r));
      };
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: async () => ({ getTracks: () => [{ stop: vi.fn() }] }) },
      });
      Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 });
      HTMLMediaElement.prototype.play = async () => undefined;
      const onCodigo = vi.fn();
      render(<LerCodigoCarga onCodigo={onCodigo} />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Ler QR do ticket/ }));
      });
      await act(async () => {
        vi.advanceTimersByTime(700);
      });
      expect(resolvedores.length).toBeGreaterThanOrEqual(2);
      await act(async () => {
        for (const r of resolvedores) r([{ rawValue: "https://x/c/K7M2-Q9T6?destino=BR-116-km-1.000" }]);
      });
      expect(onCodigo).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("celular 375 px: o campo encolhe (min-w-0) para o botão 'Conferir carga' caber na linha", () => {
    // jsdom não mede layout; a conferência de scrollWidth foi feita no navegador (T275.M9).
    render(<LerCodigoCarga onCodigo={vi.fn()} />);
    expect(screen.getByLabelText("Código da carga").className).toContain("min-w-0");
  });

  it("com BarcodeDetector: oferece 'Ler QR do ticket'; alvos de toque ≥ 44 px", () => {
    (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = class {};
    render(<LerCodigoCarga onCodigo={vi.fn()} />);
    const ler = screen.getByRole("button", { name: /Ler QR do ticket/ });
    expect(ler.className).toMatch(/min-h-\[(44|48|56)px\]/);
    expect(screen.getByRole("button", { name: "Conferir carga" }).className).toMatch(/min-h-\[(44|48|56)px\]/);
  });
});
