/**
 * NumeroInput com faixa: bloqueio aparece como erro (papel `alert`, `aria-invalid`),
 * aviso aparece como atenção (papel `status`, sem `aria-invalid`), ambos com ícone
 * e texto — nunca só cor.
 */
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NumeroInput } from "../NumeroInput";
import type { LimitesNumero } from "@/lib/domain/ficha_catalogo/_faixas";

const massa: LimitesNumero = {
  grandeza: "G-MASSA-SOLO",
  nome: "massa",
  unidade: "g",
  bloqueio: { min: 0, max: 1_000_000 },
  aviso: { min: 0, max: 10_000 },
  origemAviso: "prática — CONFERIR",
};

function montar(value: number | null, limites: LimitesNumero | null = massa) {
  render(<NumeroInput data-testid="n" value={value} onValor={() => {}} limites={limites} />);
  return screen.getByTestId("n") as HTMLInputElement;
}

describe("NumeroInput — bloqueio × aviso", () => {
  it("valor impossível: erro anunciado, campo inválido, ícone de erro e frase pedida", () => {
    const input = montar(-5);
    const alerta = screen.getByRole("alert");
    expect(alerta.textContent).toContain("Valor impossível para massa: aceito de 0 a 1.000.000 g");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(alerta.id);
    expect(alerta.querySelector("[data-icone='erro']")).not.toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("fora do usual: atenção anunciada, campo NÃO inválido, ícone próprio e frase pedida", () => {
    const input = montar(20_000);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Fora do usual (0 a 10.000 g). Confira antes de salvar.");
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(input.getAttribute("aria-describedby")).toBe(status.id);
    expect(status.querySelector("[data-icone='atencao']")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ícone de erro e de atenção são diferentes (não só cor)", () => {
    montar(-5);
    const erro = screen.getByRole("alert").querySelector("[data-icone]")!.textContent;
    document.body.innerHTML = "";
    montar(20_000);
    const atencao = screen.getByRole("status").querySelector("[data-icone]")!.textContent;
    expect(erro).not.toBe(atencao);
    expect(erro!.length).toBeGreaterThan(0);
    expect(atencao!.length).toBeGreaterThan(0);
  });

  it("valor usual, vazio ou sem faixa: nenhuma mensagem e nenhum describedby", () => {
    for (const [v, l] of [
      [250, massa],
      [null, massa],
      [-5, null],
    ] as const) {
      document.body.innerHTML = "";
      const input = montar(v, l);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("status")).toBeNull();
      expect(input.hasAttribute("aria-describedby")).toBe(false);
    }
  });

  it("mantém o describedby que o chamador já passou", () => {
    render(
      <NumeroInput data-testid="n" value={-5} onValor={() => {}} limites={massa} aria-describedby="dica" />
    );
    const input = screen.getByTestId("n");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids).toContain("dica");
    expect(ids).toContain(screen.getByRole("alert").id);
  });
});

describe("NumeroInput — texto que não é número", () => {
  it("1e+23 digitado: o campo fica inválido E mostra por quê", () => {
    const input = montar(null);
    fireEvent.change(input, { target: { value: "1e+23" } });
    const alerta = screen.getByRole("alert");
    expect(alerta.textContent).toContain("Número inválido. Use só dígitos e vírgula.");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(alerta.id);
  });

  it("a mensagem some quando o texto volta a ser número", () => {
    const input = montar(null);
    fireEvent.change(input, { target: { value: "1e+23" } });
    fireEvent.change(input, { target: { value: "12,5" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
