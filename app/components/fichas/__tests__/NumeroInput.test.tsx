/**
 * NumeroInput (T-197) — campo numérico pt-BR com rascunho de texto.
 * Simula digitação tecla a tecla com o pai controlando o valor, que é o
 * cenário em que o input controlado antigo comia a vírgula.
 */
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { NumeroInput } from "../NumeroInput";

function Pai({ inicial, espia }: { inicial?: number | null; espia: (n: number | null) => void }) {
  const [v, setV] = useState<number | null>(inicial ?? null);
  return (
    <NumeroInput
      data-testid="n"
      value={v}
      onValor={(n) => {
        espia(n);
        setV(n);
      }}
    />
  );
}

function digitar(input: HTMLInputElement, texto: string) {
  for (let i = 1; i <= texto.length; i++) {
    fireEvent.change(input, { target: { value: texto.slice(0, i) } });
  }
}

describe("NumeroInput", () => {
  it("é texto com teclado decimal (o type=number do navegador pt-BR troca o valor)", () => {
    render(<Pai espia={vi.fn()} />);
    const input = screen.getByTestId("n") as HTMLInputElement;
    expect(input.type).toBe("text");
    expect(input.inputMode).toBe("decimal");
  });

  it("mantém a vírgula durante a digitação e entrega 3,5 como 3.5", () => {
    const espia = vi.fn();
    render(<Pai espia={espia} />);
    const input = screen.getByTestId("n") as HTMLInputElement;
    digitar(input, "3,5");
    expect(input.value).toBe("3,5");
    expect(espia).toHaveBeenLastCalledWith(3.5);
  });

  it("1.234,5 é mil duzentos e trinta e quatro e meio", () => {
    const espia = vi.fn();
    render(<Pai espia={espia} />);
    const input = screen.getByTestId("n") as HTMLInputElement;
    digitar(input, "1.234,5");
    expect(espia).toHaveBeenLastCalledWith(1234.5);
    fireEvent.blur(input);
    expect(input.value).toBe("1234,5");
  });

  it("texto inválido não altera o valor e marca o campo", () => {
    const espia = vi.fn();
    render(<Pai inicial={7} espia={espia} />);
    const input = screen.getByTestId("n") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "7x" } });
    expect(espia).not.toHaveBeenCalled();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    fireEvent.blur(input);
    expect(input.value).toBe("7x");
  });

  it("apagar entrega null; valor salvo aparece com vírgula", () => {
    const espia = vi.fn();
    render(<Pai inicial={2.5} espia={espia} />);
    const input = screen.getByTestId("n") as HTMLInputElement;
    expect(input.value).toBe("2,5");
    fireEvent.change(input, { target: { value: "" } });
    expect(espia).toHaveBeenLastCalledWith(null);
  });

  it("T-248: valor só para exibir (travado) usa as casas do campo; sem casas, mostra como está", () => {
    const { rerender } = render(<NumeroInput data-testid="t" value={1.859587559942536} casas={3} disabled onValor={() => {}} />);
    expect((screen.getByTestId("t") as HTMLInputElement).value).toBe("1,860");
    rerender(<NumeroInput data-testid="t" value={12} casas={1} disabled onValor={() => {}} />);
    expect((screen.getByTestId("t") as HTMLInputElement).value).toBe("12,0");
    rerender(<NumeroInput data-testid="t" value={1.859587559942536} disabled onValor={() => {}} />);
    expect((screen.getByTestId("t") as HTMLInputElement).value).toBe("1,859587559942536");
  });

  it("T-248: campo editável nunca arredonda o que o usuário digitou", () => {
    render(<NumeroInput data-testid="e" value={1.859587559942536} onValor={() => {}} />);
    expect((screen.getByTestId("e") as HTMLInputElement).value).toBe("1,859587559942536");
  });
});
