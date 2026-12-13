import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { QrCode } from "../QrCode";

/**
 * Testes do componente <QrCode> — wrapper de QRCodeSVG da lib qrcode.react.
 *
 * Estes testes rodam SEM mock de qrcode.react — queremos validar o contrato
 * real com a library (a lib renderiza <svg> real em jsdom).
 */

describe("QrCode", () => {
  describe("renderização básica", () => {
    it("renderiza um <figure> com data-testid='qr-code'", () => {
      render(<QrCode value="https://pavicycle.app/lotes/lote-1" />);
      expect(screen.getByTestId("qr-code")).toBeInTheDocument();
    });

    it("renderiza um <svg> dentro do figure", () => {
      const { container } = render(
        <QrCode value="https://pavicycle.app/lotes/lote-1" />
      );
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
    });

    it("expõe data-qr-value com o valor codificado", () => {
      render(<QrCode value="https://pavicycle.app/lotes/lote-abc" />);
      const figure = screen.getByTestId("qr-code");
      expect(figure.getAttribute("data-qr-value")).toBe(
        "https://pavicycle.app/lotes/lote-abc"
      );
    });
  });

  describe("defaults de marca", () => {
    it("default size=128 (height do svg = 128)", () => {
      const { container } = render(<QrCode value="x" />);
      const svg = container.querySelector("svg");
      expect(svg?.getAttribute("height")).toBe("128");
      expect(svg?.getAttribute("width")).toBe("128");
    });

    it("default level=M (correção de erro 15%)", () => {
      // Indireto: QRCodeSVG aumenta complexidade do pattern em level maior.
      // Validamos pelo menos que renderiza sem erro com level=M default.
      const { container } = render(<QrCode value="x" />);
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      // Paths do QR em level M têm substantivos módulos — só garantimos
      // que existem paths/rects no SVG (não é vazio).
      const paths = svg?.querySelectorAll("path, rect");
      expect(paths?.length ?? 0).toBeGreaterThan(0);
    });

    it("bgColor branco e fgColor preto fixos (contraste máximo)", () => {
      // Validamos pelo snapshot do wrapper — a lib aplica cores nos paths.
      // Aqui só garantimos que o wrapper <figure> tem bg-white.
      render(<QrCode value="x" />);
      const figure = screen.getByTestId("qr-code");
      expect(figure.className).toMatch(/bg-white/);
    });
  });

  describe("props custom", () => {
    it("size custom sobrescreve default", () => {
      const { container } = render(<QrCode value="x" size={80} />);
      const svg = container.querySelector("svg");
      expect(svg?.getAttribute("height")).toBe("80");
      expect(svg?.getAttribute("width")).toBe("80");
    });

    it("level custom é aceito sem erro", () => {
      // Renderiza com level H (maior correção)
      const { container } = render(<QrCode value="x" level="H" />);
      expect(container.querySelector("svg")).not.toBeNull();
    });

    it("label vira <figcaption> visível", () => {
      render(<QrCode value="x" label="L-2026-001" />);
      const figcaption = screen.getByText("L-2026-001");
      expect(figcaption.tagName).toBe("FIGCAPTION");
    });

    it("sem label, NÃO renderiza <figcaption>", () => {
      const { container } = render(<QrCode value="x" />);
      const figcaption = container.querySelector("figcaption");
      expect(figcaption).toBeNull();
    });

    it("ariaLabel custom sobrescreve default", () => {
      const { container } = render(
        <QrCode value="x" ariaLabel="QR do lote ABC" />
      );
      const svg = container.querySelector("svg");
      expect(svg?.getAttribute("aria-label")).toBe("QR do lote ABC");
    });

    it("ariaLabel default quando não fornecido", () => {
      const { container } = render(
        <QrCode value="https://pavicycle.app/lotes/xyz" />
      );
      const svg = container.querySelector("svg");
      expect(svg?.getAttribute("aria-label")).toBe(
        "QR Code para https://pavicycle.app/lotes/xyz"
      );
    });

    it("className é mesclado no figure", () => {
      render(<QrCode value="x" className="shadow-md border" />);
      const figure = screen.getByTestId("qr-code");
      expect(figure.className).toMatch(/shadow-md/);
      expect(figure.className).toMatch(/border/);
    });

    it("role=img no SVG (a11y)", () => {
      const { container } = render(<QrCode value="x" />);
      const svg = container.querySelector("svg");
      expect(svg?.getAttribute("role")).toBe("img");
    });
  });

  describe("exemplos realistas", () => {
    it("QR do Detalhe do Lote — URL absoluta + label do ticket", () => {
      render(
        <QrCode
          value="https://pavicycle.app/lotes/lote-123"
          label="L-2026-001"
          size={120}
          ariaLabel="QR Code do lote L-2026-001"
        />
      );
      const figure = screen.getByTestId("qr-code");
      expect(figure.getAttribute("data-qr-value")).toBe(
        "https://pavicycle.app/lotes/lote-123"
      );
      expect(screen.getByText("L-2026-001")).toBeInTheDocument();
    });

    it("QR do preview no form — codifica ticket (lote ainda não salvo)", () => {
      render(<QrCode value="L-2026-NOVO" label="L-2026-NOVO" size={80} />);
      const figure = screen.getByTestId("qr-code");
      expect(figure.getAttribute("data-qr-value")).toBe("L-2026-NOVO");
    });
  });
});
