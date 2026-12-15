import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AvisoRascunho, ConfirmarDescarte, IndicadorRascunho, dataHoraDoRascunho } from "../RascunhoUi";

// 2026-12-01 15:30 UTC = 12:30 em America/Sao_Paulo (UTC-3).
const SALVO = Date.UTC(2026, 11, 1, 15, 30, 0);

describe("dataHoraDoRascunho", () => {
  it("usa o fuso da instalação", () => {
    expect(dataHoraDoRascunho(SALVO)).toEqual({ data: "01/12/2026", hora: "12:30" });
  });
});

describe("AvisoRascunho", () => {
  it("diz de quando é o rascunho e oferece os dois botões", () => {
    render(<AvisoRascunho salvoEm={SALVO} aoContinuar={vi.fn()} aoDescartar={vi.fn()} />);
    expect(screen.getByText(/Você tem um rascunho deste formulário, de 01\/12\/2026 às 12:30\. Continuar de onde parou\?/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continuar rascunho" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Descartar rascunho" })).toBeInTheDocument();
  });

  it("é anunciado a leitor de tela e recebe o foco", () => {
    render(<AvisoRascunho salvoEm={SALVO} aoContinuar={vi.fn()} aoDescartar={vi.fn()} />);
    const aviso = screen.getByRole("alertdialog");
    expect(aviso).toHaveAccessibleName(/rascunho/i);
    expect(aviso).toHaveAccessibleDescription(/Continuar de onde parou/);
    expect(aviso).toHaveFocus();
  });

  it("os botões têm alvo de toque de pelo menos 44 px e chamam as ações", () => {
    const aoContinuar = vi.fn();
    const aoDescartar = vi.fn();
    render(<AvisoRascunho salvoEm={SALVO} aoContinuar={aoContinuar} aoDescartar={aoDescartar} />);
    for (const b of screen.getAllByRole("button")) expect(b.className).toMatch(/min-h-\[44px\]/);
    fireEvent.click(screen.getByRole("button", { name: "Continuar rascunho" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar rascunho" }));
    expect(aoContinuar).toHaveBeenCalledTimes(1);
    expect(aoDescartar).toHaveBeenCalledTimes(1);
  });
});

describe("IndicadorRascunho", () => {
  it("mostra a hora do último salvamento e some sem rascunho", () => {
    const { rerender } = render(<IndicadorRascunho salvoEm={SALVO} />);
    expect(screen.getByText("Rascunho salvo neste aparelho às 12:30")).toBeInTheDocument();
    rerender(<IndicadorRascunho salvoEm={null} />);
    expect(screen.queryByText(/Rascunho salvo/)).not.toBeInTheDocument();
  });
});

describe("ConfirmarDescarte", () => {
  it("pergunta e só 'Descartar' descarta; 'Continuar preenchendo' mantém", () => {
    const aoDescartar = vi.fn();
    const onOpenChange = vi.fn();
    render(<ConfirmarDescarte open onOpenChange={onOpenChange} aoDescartar={aoDescartar} />);
    expect(screen.getByText("Descartar o que você digitou?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continuar preenchendo" }));
    expect(aoDescartar).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(aoDescartar).toHaveBeenCalledTimes(1);
  });
});
