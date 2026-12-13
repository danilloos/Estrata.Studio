import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DateRangePicker } from "../DateRangePicker";

/**
 * DateRangePicker (T-28) — smoke tests.
 *
 * Foco: o componente é um wrapper controlled que dispara onChange com o
 * novo par { inicio, fim }. Não tem state interno (exceto vazio).
 */
describe("DateRangePicker", () => {
  it("renderiza 2 inputs date + aria-label do grupo", () => {
    render(
      <DateRangePicker
        value={{ inicio: null, fim: null }}
        onChange={() => {}}
      />
    );
    expect(screen.getByLabelText("Intervalo de datas")).toBeInTheDocument();
    expect(screen.getByLabelText("Início")).toBeInTheDocument();
    expect(screen.getByLabelText("Fim")).toBeInTheDocument();
  });

  it("exibe valores passados (controlado)", () => {
    render(
      <DateRangePicker
        value={{ inicio: "2026-07-01", fim: "2026-07-31" }}
        onChange={() => {}}
      />
    );
    expect(screen.getByTestId("date-range-inicio")).toHaveValue("2026-07-01");
    expect(screen.getByTestId("date-range-fim")).toHaveValue("2026-07-31");
  });

  it("dispara onChange ao mudar input início", () => {
    const onChange = vi.fn();
    render(
      <DateRangePicker value={{ inicio: null, fim: null }} onChange={onChange} />
    );
    fireEvent.change(screen.getByTestId("date-range-inicio"), {
      target: { value: "2026-07-15" },
    });
    expect(onChange).toHaveBeenCalledWith({ inicio: "2026-07-15", fim: null });
  });

  it("disporta onChange com null quando campo esvaziado", () => {
    const onChange = vi.fn();
    render(
      <DateRangePicker
        value={{ inicio: "2026-07-01", fim: null }}
        onChange={onChange}
      />
    );
    fireEvent.change(screen.getByTestId("date-range-inicio"), {
      target: { value: "" },
    });
    expect(onChange).toHaveBeenCalledWith({ inicio: null, fim: null });
  });

  it("mostra botão limpar quando algum valor está preenchido", () => {
    render(
      <DateRangePicker
        value={{ inicio: "2026-07-01", fim: null }}
        onChange={() => {}}
      />
    );
    expect(screen.getByTestId("date-range-clear")).toBeInTheDocument();
  });

  it("não mostra botão limpar quando ambos vazios (default)", () => {
    render(
      <DateRangePicker
        value={{ inicio: null, fim: null }}
        onChange={() => {}}
      />
    );
    expect(screen.queryByTestId("date-range-clear")).not.toBeInTheDocument();
  });

  it("botão limpar dispara onChange com { null, null }", () => {
    const onChange = vi.fn();
    render(
      <DateRangePicker
        value={{ inicio: "2026-07-01", fim: "2026-07-31" }}
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByTestId("date-range-clear"));
    expect(onChange).toHaveBeenCalledWith({ inicio: null, fim: null });
  });

  it("alwaysShowClear=true exibe limpar mesmo com campos vazios", () => {
    render(
      <DateRangePicker
        value={{ inicio: null, fim: null }}
        onChange={() => {}}
        alwaysShowClear
      />
    );
    expect(screen.getByTestId("date-range-clear")).toBeInTheDocument();
  });
});
