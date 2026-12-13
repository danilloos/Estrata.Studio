import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Dropzone } from "../Dropzone";

// Helper para criar File fake
function file(name: string, size = 1024, type = "application/pdf"): File {
  const f = new File(["fake content"], name, { type });
  Object.defineProperty(f, "size", { value: size, configurable: true });
  return f;
}

describe("Dropzone", () => {
  describe("estado vazio", () => {
    it("renderiza label default + hint de formato", () => {
      render(<Dropzone />);
      expect(
        screen.getByText("Arraste arquivos aqui ou clique para selecionar")
      ).toBeInTheDocument();
      expect(screen.getByText(/Aceita: application\/pdf/)).toBeInTheDocument();
    });

    it("customiza label e hint", () => {
      render(
        <Dropzone label="Solte o PDF da NF-e aqui" hint="Máx 5 MB" />
      );
      expect(screen.getByText("Solte o PDF da NF-e aqui")).toBeInTheDocument();
      expect(screen.getByText("Máx 5 MB")).toBeInTheDocument();
    });

    it("input[type=file] tem accept default = application/pdf", () => {
      render(<Dropzone />);
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      expect(input.accept).toBe("application/pdf");
    });

    it("input[type=file] aceita múltiplos quando multiple=true", () => {
      render(<Dropzone multiple />);
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      expect(input.multiple).toBe(true);
    });
  });

  describe("seleção via input", () => {
    it("onChange dispara onFiles com array de File", () => {
      const onFiles = vi.fn();
      render(<Dropzone onFiles={onFiles} />);
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      const f = file("nota.pdf");
      fireEvent.change(input, { target: { files: [f] } });
      expect(onFiles).toHaveBeenCalledWith([f]);
    });

    it("multiple=false descarta arquivos extras (mantém apenas o primeiro)", () => {
      const onFiles = vi.fn();
      render(<Dropzone multiple={false} onFiles={onFiles} />);
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      const a = file("a.pdf");
      const b = file("b.pdf");
      fireEvent.change(input, { target: { files: [a, b] } });
      expect(onFiles).toHaveBeenCalledWith([a]);
    });

    it("multiple=true mantém todos", () => {
      const onFiles = vi.fn();
      render(<Dropzone multiple onFiles={onFiles} />);
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      const a = file("a.pdf");
      const b = file("b.pdf");
      fireEvent.change(input, { target: { files: [a, b] } });
      expect(onFiles).toHaveBeenCalledWith([a, b]);
    });
  });

  describe("drag-and-drop", () => {
    it("dragOver ativa estado de arrasto (data-dragging=true)", () => {
      const { container } = render(<Dropzone />);
      const label = container.querySelector("label") as HTMLElement;
      fireEvent.dragOver(label, {
        dataTransfer: { files: [] },
      });
      expect(label.getAttribute("data-dragging")).toBe("true");
    });

    it("dragLeave volta ao estado normal", () => {
      const { container } = render(<Dropzone />);
      const label = container.querySelector("label") as HTMLElement;
      fireEvent.dragOver(label, { dataTransfer: { files: [] } });
      fireEvent.dragLeave(label, { dataTransfer: { files: [] } });
      expect(label.getAttribute("data-dragging")).toBe("false");
    });

    it("drop chama onFiles com arquivos do dataTransfer", () => {
      const onFiles = vi.fn();
      const { container } = render(<Dropzone onFiles={onFiles} />);
      const label = container.querySelector("label") as HTMLElement;
      const f = file("solto.pdf");
      fireEvent.drop(label, {
        dataTransfer: { files: [f] },
      });
      expect(onFiles).toHaveBeenCalledWith([f]);
    });
  });

  describe("estado com arquivo selecionado", () => {
    it("exibe nome + tamanho (KB) do arquivo", () => {
      render(<Dropzone />);
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      fireEvent.change(input, {
        target: { files: [file("nota-fiscal.pdf", 2048)] },
      });
      expect(screen.getByText("nota-fiscal.pdf")).toBeInTheDocument();
      expect(screen.getByText("2 KB")).toBeInTheDocument(); // 2048/1024 = 2 KB
    });

    it("botão × remove o arquivo e chama onFiles([])", () => {
      const onFiles = vi.fn();
      render(<Dropzone onFiles={onFiles} />);
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      fireEvent.change(input, { target: { files: [file("x.pdf")] } });
      expect(onFiles).toHaveBeenCalledTimes(1);

      const removeBtn = screen.getByLabelText("Remover x.pdf");
      fireEvent.click(removeBtn);
      expect(onFiles).toHaveBeenCalledWith([]);
      // Volta pro estado vazio
      expect(
        screen.getByText("Arraste arquivos aqui ou clique para selecionar")
      ).toBeInTheDocument();
    });
  });

  describe("estrutura visual (tokens)", () => {
    it("área default tem borda dashed lichen + bg-paper", () => {
      const { container } = render(<Dropzone />);
      const label = container.querySelector("label") as HTMLElement;
      expect(label.className).toMatch(/border-dashed/);
      expect(label.className).toMatch(/border-lichen/);
      expect(label.className).toMatch(/bg-paper/);
    });

    it("área em arrasto usa border-accent-500 + bg-hover-row", () => {
      const { container } = render(<Dropzone />);
      const label = container.querySelector("label") as HTMLElement;
      fireEvent.dragOver(label, { dataTransfer: { files: [] } });
      expect(label.className).toMatch(/border-accent-500/);
      expect(label.className).toMatch(/bg-hover-row/);
    });
  });
});
