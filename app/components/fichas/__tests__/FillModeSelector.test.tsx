/**
 * Testes do FillModeSelector (T-40.B Phase 2b).
 *
 * Valida:
 *   - Renderiza 2 estados (Copiar · Série)
 *   - Marca opção atual como ativa
 *   - onChange propagado com FillPattern correto
 *   - Estado disabled desabilita ambas as opções
 *   - Acessibilidade (role=radiogroup + aria-label)
 *   - Estrutura visual (espelha tokens SegmentedControl)
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { FillModeSelector } from "../FillModeSelector";

describe("FillModeSelector", () => {
  describe("renderização básica", () => {
    it("renderiza 2 opções (Copiar e Série)", () => {
      render(
        <FillModeSelector value="copy" onChange={() => {}} />
      );
      expect(screen.getByText("Copiar")).toBeInTheDocument();
      expect(screen.getByText("Série")).toBeInTheDocument();
    });

    it("marca Copiar como ativa quando value=copy", () => {
      const { container } = render(
        <FillModeSelector value="copy" onChange={() => {}} />
      );
      const copy = container.querySelector('[data-segmented-option="copy"]') as HTMLElement;
      const series = container.querySelector('[data-segmented-option="series"]') as HTMLElement;
      expect(copy.getAttribute("data-active")).toBe("true");
      expect(series.getAttribute("data-active")).toBe("false");
    });

    it("marca Série como ativa quando value=series", () => {
      const { container } = render(
        <FillModeSelector value="series" onChange={() => {}} />
      );
      const copy = container.querySelector('[data-segmented-option="copy"]') as HTMLElement;
      const series = container.querySelector('[data-segmented-option="series"]') as HTMLElement;
      expect(copy.getAttribute("data-active")).toBe("false");
      expect(series.getAttribute("data-active")).toBe("true");
    });
  });

  describe("interação", () => {
    it("clique em Série chama onChange('series')", () => {
      const onChange = vi.fn();
      render(<FillModeSelector value="copy" onChange={onChange} />);
      fireEvent.click(screen.getByText("Série"));
      expect(onChange).toHaveBeenCalledWith("series");
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("clique em Copiar chama onChange('copy')", () => {
      const onChange = vi.fn();
      render(<FillModeSelector value="series" onChange={onChange} />);
      fireEvent.click(screen.getByText("Copiar"));
      expect(onChange).toHaveBeenCalledWith("copy");
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("clique na opção atual também dispara onChange (caller decide ignorar)", () => {
      const onChange = vi.fn();
      render(<FillModeSelector value="copy" onChange={onChange} />);
      fireEvent.click(screen.getByText("Copiar"));
      expect(onChange).toHaveBeenCalledWith("copy");
    });
  });

  describe("estado disabled", () => {
    it("disabled=true desabilita ambas as opções", () => {
      const onChange = vi.fn();
      const { container } = render(
        <FillModeSelector value="copy" onChange={onChange} disabled />
      );
      const copy = container.querySelector('[data-segmented-option="copy"]') as HTMLButtonElement;
      const series = container.querySelector('[data-segmented-option="series"]') as HTMLButtonElement;
      expect(copy.disabled).toBe(true);
      expect(series.disabled).toBe(true);
    });

    it("disabled=true impede onChange (clique em disabled é ignorado)", () => {
      const onChange = vi.fn();
      render(<FillModeSelector value="copy" onChange={onChange} disabled />);
      fireEvent.click(screen.getByText("Série"));
      expect(onChange).not.toHaveBeenCalled();
    });

    it("disabled=false (default) mantém ambas as opções habilitadas", () => {
      const { container } = render(
        <FillModeSelector value="copy" onChange={() => {}} />
      );
      const copy = container.querySelector('[data-segmented-option="copy"]') as HTMLButtonElement;
      const series = container.querySelector('[data-segmented-option="series"]') as HTMLButtonElement;
      expect(copy.disabled).toBe(false);
      expect(series.disabled).toBe(false);
    });
  });

  describe("acessibilidade", () => {
    it("container tem role=radiogroup com aria-label pt-BR", () => {
      render(<FillModeSelector value="copy" onChange={() => {}} />);
      const group = screen.getByRole("radiogroup");
      expect(group.getAttribute("aria-label")).toBe("Padrão do fill handle");
    });

    it("cada opção tem role=radio + aria-checked correto", () => {
      render(<FillModeSelector value="copy" onChange={() => {}} />);
      const radios = screen.getAllByRole("radio");
      expect(radios).toHaveLength(2);
      expect(radios[0].getAttribute("aria-checked")).toBe("true"); // copy
      expect(radios[1].getAttribute("aria-checked")).toBe("false"); // series
    });

    it("navegação por teclado via Tab alcança ambas as opções", () => {
      render(<FillModeSelector value="copy" onChange={() => {}} />);
      const radios = screen.getAllByRole("radio");
      // Mesmo disabled=false, opções devem ser focusáveis (roving tabindex
      // é responsabilidade do parent; SegmentedControl usa <button type=button>
      // que é naturalmente focusável via Tab).
      radios.forEach((r) => {
        expect(r.tagName).toBe("BUTTON");
      });
    });
  });

  describe("className forwarding", () => {
    it("className custom é aplicado no container", () => {
      const { container } = render(
        <FillModeSelector
          value="copy"
          onChange={() => {}}
          className="my-custom-class"
        />
      );
      const root = container.querySelector("[data-segmented-control]") as HTMLElement;
      expect(root.className).toMatch(/my-custom-class/);
    });
  });

  describe("tipagem FillPattern", () => {
    // Testes de compilação: se o componente estiver tipado corretamente,
    // aceita apenas "copy" | "series" — TypeScript reclama em anything else.
    // (Estes são no-op em runtime mas fixtures de compilação.)
    it("aceita value='copy'", () => {
      render(<FillModeSelector value="copy" onChange={() => {}} />);
      expect(screen.getByText("Copiar")).toBeInTheDocument();
    });

    it("aceita value='series'", () => {
      render(<FillModeSelector value="series" onChange={() => {}} />);
      expect(screen.getByText("Série")).toBeInTheDocument();
    });
  });
});
