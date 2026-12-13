import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ListaNiveis } from "../ListaNiveis";
import type { ItemNivel } from "../niveis_itens";

const ITENS: ItemNivel[] = [
  { chave: "L1", titulo: "Zona Z01", descricao: "Norte", resumo: "2 trechos homogêneos · 3 obras", cor: "#1d5bbf", desabilitado: false },
  { chave: "L2", titulo: "Zona Z02", descricao: null, resumo: "Nenhuma obra com estes filtros", cor: "#a36a14", desabilitado: true },
  { chave: "concessao", titulo: "Toda a concessão", descricao: null, resumo: "1 obra", cor: "#889494", desabilitado: false },
];

function setup(over: Partial<React.ComponentProps<typeof ListaNiveis>> = {}) {
  const p = { titulo: "Zonas", itens: ITENS, onEscolher: vi.fn(), vazio: "Nenhum.", onLimpar: vi.fn(), ...over };
  render(<ListaNiveis {...p} />);
  return p;
}

describe("ListaNiveis (T-281)", () => {
  it("cada item é um botão com título, descrição e contagens", () => {
    setup();
    const b = screen.getByRole("button", { name: /Zona Z01/ });
    expect(b).toHaveTextContent("Norte");
    expect(b).toHaveTextContent("2 trechos homogêneos · 3 obras");
    expect(b.className).toContain("min-h-[44px]");
  });
  it("clique escolhe pela chave; item sem obra fica desabilitado e diz por quê", () => {
    const p = setup();
    fireEvent.click(screen.getByRole("button", { name: /Toda a concessão/ }));
    expect(p.onEscolher).toHaveBeenCalledWith("concessao");
    const off = screen.getByRole("button", { name: /Zona Z02/ });
    expect(off).toBeDisabled();
    expect(off).toHaveTextContent("Nenhuma obra com estes filtros");
    fireEvent.click(off);
    expect(p.onEscolher).toHaveBeenCalledTimes(1);
  });
  it("cabeçalho pode receber foco por código (tabIndex -1)", () => {
    setup();
    const h = screen.getByRole("heading", { name: "Zonas" });
    h.focus();
    expect(document.activeElement).toBe(h);
  });
  it("todos desabilitados pelos filtros: mostra o texto e Limpar filtros, mantendo os itens", () => {
    const p = setup({ itens: [ITENS[1]], vazio: "Nenhuma obra desta zona passa nos filtros." });
    expect(screen.getByText("Nenhuma obra desta zona passa nos filtros.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Zona Z02/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(p.onLimpar).toHaveBeenCalled();
  });
  it("com item habilitado não mostra o aviso de vazio", () => {
    setup({ vazio: "Nenhuma obra desta zona passa nos filtros." });
    expect(screen.queryByText("Nenhuma obra desta zona passa nos filtros.")).toBeNull();
  });
  it("sem itens: texto e Limpar filtros", () => {
    const p = setup({ itens: [], vazio: "Nenhuma obra desta zona passa nos filtros." });
    expect(screen.getByText("Nenhuma obra desta zona passa nos filtros.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(p.onLimpar).toHaveBeenCalled();
  });
});
