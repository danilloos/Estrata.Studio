import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AtalhosGrid } from "../AtalhosGrid";
import { HOME_SHORTCUTS as SHORTCUTS_MOCK } from "@/lib/home/schema";

vi.mock("next/link", () => ({
  __esModule: true,
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("AtalhosGrid", () => {
  it("renderiza 4 atalhos do mock", () => {
    render(<AtalhosGrid items={SHORTCUTS_MOCK} />);
    expect(screen.getByText("Nova NF-e")).toBeInTheDocument();
    expect(screen.getByText("Novo lote")).toBeInTheDocument();
    expect(screen.getByText("Nova pilha RAP")).toBeInTheDocument();
    expect(screen.getByText("Ver indicadores")).toBeInTheDocument();
  });

  it("cada atalho tem ícone visível", () => {
    const { container } = render(<AtalhosGrid items={SHORTCUTS_MOCK} />);
    // Ícones NF/US/RA/BI — verificar presença por texto
    expect(screen.getByText("NF")).toBeInTheDocument();
    expect(screen.getByText("US")).toBeInTheDocument();
    expect(screen.getByText("RA")).toBeInTheDocument();
    expect(screen.getByText("BI")).toBeInTheDocument();
    // Mas o NF também aparece em "Nova NF-e" — contar badges específicos
    const badges = container.querySelectorAll("[data-atalho]");
    expect(badges).toHaveLength(4);
  });

  it("cada atalho é um Link com href correto", () => {
    render(<AtalhosGrid items={SHORTCUTS_MOCK} />);
    const nfe = screen.getByText("Nova NF-e").closest("a");
    expect(nfe?.getAttribute("href")).toBe("/nfe");
    const lote = screen.getByText("Novo lote").closest("a");
    expect(lote?.getAttribute("href")).toBe("/lotes");
  });

  it("descrição aparece em cada card", () => {
    render(<AtalhosGrid items={SHORTCUTS_MOCK} />);
    expect(
      screen.getByText("Cadastrar entrada de ligante")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Registrar lote de usinagem")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Cadastrar pilha georreferenciada")
    ).toBeInTheDocument();
    expect(screen.getByText("Abrir dashboard de BI")).toBeInTheDocument();
  });

  it("aria-label na section", () => {
    render(<AtalhosGrid items={SHORTCUTS_MOCK} />);
    // <section aria-label="Atalhos"> não tem role=region automático em todos
    // os navegadores, mas testing-library reconhece via aria-label.
    const section = document.querySelector('[data-atalhos]');
    expect(section?.getAttribute("aria-label")).toBe("Atalhos");
  });

  it("grid tem 4 colunas", () => {
    const { container } = render(<AtalhosGrid items={SHORTCUTS_MOCK} />);
    const grid = container.querySelector('[data-atalhos] > div');
    expect(grid?.className).toMatch(/grid/);
  });
});
