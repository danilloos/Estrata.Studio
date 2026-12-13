import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PeriodoAplicacaoCampo } from "../PeriodoAplicacaoCampo";

const P1 = "11111111-1111-1111-1111-111111111111";
const P2 = "22222222-2222-2222-2222-222222222222";

const aberto = { id: P1, mes_referencia: "2026-11-01", numero: 1, status: "aberto" };
const fechado = { id: P2, mes_referencia: "2026-11-01", numero: 2, status: "fechado" };

function montar(over: Partial<React.ComponentProps<typeof PeriodoAplicacaoCampo>> = {}) {
  const onChange = vi.fn();
  render(
    <PeriodoAplicacaoCampo
      periodos={[]}
      data="2026-11-10"
      valor=""
      onChange={onChange}
      inputClassName="x"
      {...over}
    />
  );
  return { onChange };
}

describe("PeriodoAplicacaoCampo", () => {
  it("não mostra nada enquanto a data não está completa", () => {
    montar({ data: "", periodos: [aberto] });
    expect(screen.queryByTestId("aplicacao-periodo-campo")).toBeNull();
  });

  it("0 períodos no mês: avisa que a aplicação não fica travada", () => {
    montar({ periodos: [{ ...aberto, mes_referencia: "2026-10-01" }] });
    expect(screen.getByTestId("aplicacao-periodo-aviso").textContent).toBe(
      "Sem período: esta aplicação não ficará travada até existir período do mês."
    );
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("1 período aberto: mostra o aviso automático, sem seletor", () => {
    montar({ periodos: [aberto] });
    expect(screen.getByTestId("aplicacao-periodo-aviso").textContent).toBe(
      "Período do mês: 11/2026 · nº 1 · Aberto (automático)."
    );
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("1 período não aberto: explica que precisa reabrir", () => {
    montar({ periodos: [fechado] });
    expect(screen.getByTestId("aplicacao-periodo-aviso").textContent).toMatch(/Peça ao gestor para reabrir/);
  });

  it("2 períodos: mostra o seletor obrigatório e avisa a escolha", () => {
    const { onChange } = montar({ periodos: [aberto, fechado] });
    const sel = screen.getByTestId("aplicacao-periodo_medicao_id") as HTMLSelectElement;
    expect(screen.getByText(/Período \*/)).toBeTruthy();
    expect(sel.options.length).toBe(3);
    fireEvent.change(sel, { target: { value: P1 } });
    expect(onChange).toHaveBeenCalledWith(P1);
  });

  it("mostra o erro do campo", () => {
    montar({ periodos: [aberto, fechado], error: "Escolha o período." });
    expect(screen.getByText("Escolha o período.")).toBeTruthy();
  });
});
