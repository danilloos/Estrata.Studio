import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SegmentoDeslizante } from "../SegmentoDeslizante";

const OPCOES = [
  { valor: "a" as const, rotulo: "Primeira" },
  { valor: "b" as const, rotulo: "Segunda opção", rotuloCurto: "Segunda" },
] as const;

describe("T-216 SegmentoDeslizante", () => {
  it("como radio: grupo nomeado, opção ativa marcada e só ela no Tab", () => {
    render(<SegmentoDeslizante rotulo="Vista" opcoes={OPCOES} valor="a" onChange={vi.fn()} />);
    expect(screen.getByRole("radiogroup", { name: "Vista" })).toBeInTheDocument();
    const a = screen.getByRole("radio", { name: "Primeira" });
    const b = screen.getByRole("radio", { name: "Segunda opção" });
    expect(a).toHaveAttribute("aria-checked", "true");
    expect(b).toHaveAttribute("aria-checked", "false");
    expect(a).toHaveAttribute("tabindex", "0");
    expect(b).toHaveAttribute("tabindex", "-1");
  });

  it("como alternar: botões com aria-pressed dentro de um group", () => {
    render(<SegmentoDeslizante rotulo="Mapa de fundo" semantica="alternar" opcoes={OPCOES} valor="b" onChange={vi.fn()} />);
    expect(screen.getByRole("group", { name: "Mapa de fundo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Primeira" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Segunda opção" })).toHaveAttribute("aria-pressed", "true");
  });

  it("clicar na outra opção avisa; clicar na ativa não", () => {
    const onChange = vi.fn();
    render(<SegmentoDeslizante rotulo="Vista" opcoes={OPCOES} valor="a" onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: "Primeira" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Segunda opção" }));
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("seta do teclado troca a opção no radio", () => {
    const onChange = vi.fn();
    render(<SegmentoDeslizante rotulo="Vista" opcoes={OPCOES} valor="a" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole("radio", { name: "Primeira" }), { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("indicador desliza só com transform e para em movimento reduzido", () => {
    const { rerender } = render(<SegmentoDeslizante rotulo="Vista" opcoes={OPCOES} valor="a" onChange={vi.fn()} />);
    const ind = screen.getByTestId("segmento-indicador");
    expect(ind.className).toMatch(/translate-x-0/);
    expect(ind.className).toMatch(/transition-transform/);
    expect(ind.className).toMatch(/duration-panel/);
    expect(ind.className).toMatch(/motion-reduce:transition-none/);
    rerender(<SegmentoDeslizante rotulo="Vista" opcoes={OPCOES} valor="b" onChange={vi.fn()} />);
    expect(ind.className).toMatch(/translate-x-full/);
  });

  it("compacto mantém a área de toque de 44 px por pseudo-elemento", () => {
    render(<SegmentoDeslizante rotulo="Vista" compacto opcoes={OPCOES} valor="a" onChange={vi.fn()} />);
    const c = screen.getByRole("radio", { name: "Primeira" }).className;
    expect(c).toMatch(/\bh-7\b/);
    expect(c).toMatch(/before:-inset-y-2/);
  });
});
