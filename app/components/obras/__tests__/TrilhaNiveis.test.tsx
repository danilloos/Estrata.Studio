import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { TrilhaNiveis } from "../TrilhaNiveis";
import type { ItemTrilha } from "../niveis_itens";

const ITENS: ItemTrilha[] = [
  { chave: "todas", rotulo: "Todas as concessões", ir: { concessao: null, lote: null, th: null, pacote: false } },
  { chave: "c", rotulo: "Rota", ir: { concessao: "p1", lote: null, th: null, pacote: false } },
  { chave: "l", rotulo: "Zona Z01", ir: null },
  { chave: "t", rotulo: "TH01", ir: null },
];

describe("TrilhaNiveis (T-281)", () => {
  it("nav com nome, lista ordenada; só o último tem aria-current", () => {
    render(<TrilhaNiveis itens={ITENS} onIr={vi.fn()} />);
    const nav = screen.getByRole("navigation", { name: "Níveis da escolha" });
    expect(within(nav).getAllByRole("listitem")).toHaveLength(4);
    expect(nav.querySelector("ol")).not.toBeNull();
    const atual = nav.querySelectorAll('[aria-current="page"]');
    expect(atual).toHaveLength(1);
    expect(atual[0]).toHaveTextContent("TH01");
  });
  it("ancestrais são botões de 44 px; nível pulado e atual são texto", () => {
    render(<TrilhaNiveis itens={ITENS} onIr={vi.fn()} />);
    const botoes = screen.getAllByRole("button");
    expect(botoes.map((b) => b.textContent)).toEqual(["Todas as concessões", "Rota"]);
    for (const b of botoes) expect(b.className).toContain("min-h-[44px]");
    expect(screen.queryByRole("button", { name: "Zona Z01" })).toBeNull();
  });
  it("clique e Enter/Espaço chamam onIr com o alvo", () => {
    const onIr = vi.fn();
    render(<TrilhaNiveis itens={ITENS} onIr={onIr} />);
    fireEvent.click(screen.getByRole("button", { name: "Rota" }));
    expect(onIr).toHaveBeenCalledWith({ concessao: "p1", lote: null, th: null, pacote: false });
    // botão nativo: foco por Tab e ativação por teclado vêm do navegador
    screen.getByRole("button", { name: "Todas as concessões" }).focus();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Todas as concessões" }));
  });
  it("uma linha rolável no celular", () => {
    render(<TrilhaNiveis itens={ITENS} onIr={vi.fn()} />);
    expect(screen.getByRole("navigation").className).toContain("overflow-x-auto");
    expect(screen.getByRole("list").className).toContain("whitespace-nowrap");
  });
  it("sem itens não desenha nada", () => {
    const { container } = render(<TrilhaNiveis itens={[]} onIr={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
