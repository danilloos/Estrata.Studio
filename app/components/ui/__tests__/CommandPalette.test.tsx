import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CommandPalette, type CommandItem } from "../CommandPalette";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const ITEMS: CommandItem[] = [
  { id: "1", label: "Lote L-2026-0481", href: "/lotes/481", grupo: "IR PARA", secaoPastel: "chain" },
  { id: "2", label: "Ficha FE-07-0231", href: "/fichas", grupo: "IR PARA" },
  { id: "3", label: "Trocar obra ativa", href: "/home?seletor=1", grupo: "AÇÕES" },
];

describe("CommandPalette", () => {
  it("fechado por default — sem input visível", () => {
    render(<CommandPalette items={ITEMS} />);
    expect(screen.queryByPlaceholderText(/ir para lote/i)).not.toBeInTheDocument();
  });

  it("Ctrl+K abre a paleta", () => {
    render(<CommandPalette items={ITEMS} />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByPlaceholderText(/ir para lote/i)).toBeInTheDocument();
  });

  it("Ctrl+K de novo fecha (toggle)", () => {
    render(<CommandPalette items={ITEMS} />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.queryByPlaceholderText(/ir para lote/i)).not.toBeInTheDocument();
  });

  it("agrupa por IR PARA / AÇÕES", () => {
    render(<CommandPalette items={ITEMS} />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByText("IR PARA")).toBeInTheDocument();
    expect(screen.getByText("AÇÕES")).toBeInTheDocument();
  });

  it("digitar filtra os resultados", () => {
    render(<CommandPalette items={ITEMS} />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(screen.getByPlaceholderText(/ir para lote/i), {
      target: { value: "0481" },
    });
    expect(screen.getByText("Lote L-2026-0481")).toBeInTheDocument();
    expect(screen.queryByText("Ficha FE-07-0231")).not.toBeInTheDocument();
    expect(screen.queryByText("AÇÕES")).not.toBeInTheDocument();
  });

  it("clique num resultado navega e fecha a paleta", () => {
    render(<CommandPalette items={ITEMS} />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.mouseDown(screen.getByText("Lote L-2026-0481"));
    expect(push).toHaveBeenCalledWith("/lotes/481");
    expect(screen.queryByPlaceholderText(/ir para lote/i)).not.toBeInTheDocument();
  });
});
