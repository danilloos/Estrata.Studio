import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Logo, MarcaCliente } from "../MarcaCliente";
import type { MarcaCliente as Marca } from "@/lib/obra/marca";

const base: Marca = {
  tenantNome: "Concessionária Exemplo",
  tenantLogoUrl: "https://x/t.png",
  concessoes: [{ id: "p1", nome: "Concessão Exemplo", logoUrl: "https://x/p1.png" }],
};

describe("T-210 MarcaCliente", () => {
  it("mostra o logo do cliente e, com uma concessão só, o da concessão", () => {
    render(<MarcaCliente marca={base} concessaoId={null} />);
    expect(screen.getByRole("img", { name: "Concessionária Exemplo" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Concessão Exemplo" })).toBeInTheDocument();
  });

  it("sem logo cadastrado mostra o nome em texto", () => {
    render(<MarcaCliente marca={{ ...base, tenantLogoUrl: null, concessoes: [{ id: "p1", nome: "Concessão Exemplo", logoUrl: null }] }} concessaoId={null} />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("Concessionária Exemplo")).toBeInTheDocument();
    expect(screen.getByText("Concessão Exemplo")).toBeInTheDocument();
  });

  it("logo quebrado (erro ao carregar) vira o nome em texto", () => {
    render(<MarcaCliente marca={base} concessaoId={null} />);
    fireEvent.error(screen.getByRole("img", { name: "Concessionária Exemplo" }));
    expect(screen.queryByRole("img", { name: "Concessionária Exemplo" })).toBeNull();
    expect(screen.getByText("Concessionária Exemplo")).toBeInTheDocument();
  });

  it("com duas concessões, a da concessão só aparece quando o filtro escolhe uma", () => {
    const duas: Marca = { ...base, concessoes: [...base.concessoes, { id: "p2", nome: "Outra", logoUrl: null }] };
    const { rerender } = render(<MarcaCliente marca={duas} concessaoId={null} />);
    expect(screen.queryByText("Outra")).toBeNull();
    expect(screen.queryByRole("img", { name: "Concessão Exemplo" })).toBeNull();
    rerender(<MarcaCliente marca={duas} concessaoId="p2" />);
    expect(screen.getByText("Outra")).toBeInTheDocument();
  });

  it("logo que falhou antes da hidratação (img completa sem largura) também vira texto", () => {
    const desc = Object.getOwnPropertyDescriptors(HTMLImageElement.prototype);
    Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true, get: () => true });
    Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { configurable: true, get: () => 0 });
    try {
      render(<MarcaCliente marca={base} concessaoId={null} />);
      expect(screen.queryByRole("img", { name: "Concessionária Exemplo" })).toBeNull();
      expect(screen.getByText("Concessionária Exemplo")).toBeInTheDocument();
    } finally {
      Object.defineProperty(HTMLImageElement.prototype, "complete", desc.complete);
      Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", desc.naturalWidth);
    }
  });
});

describe("T-216 Logo", () => {
  it("logo quebrada de um cliente não esconde a do próximo", () => {
    const { rerender } = render(<Logo url="https://x/a.png" nome="Cliente A" />);
    fireEvent.error(screen.getByRole("img", { name: "Cliente A" }));
    expect(screen.queryByRole("img")).toBeNull();
    rerender(<Logo url="https://x/b.png" nome="Cliente B" />);
    expect(screen.getByRole("img", { name: "Cliente B" })).toHaveAttribute("src", "https://x/b.png");
  });

  it("no cabeçalho a logo tem 40 px em tela larga e 32 px em tela estreita", () => {
    render(<Logo url="https://x/t.png" nome="Concessionária Exemplo" />);
    const c = screen.getByRole("img", { name: "Concessionária Exemplo" }).className;
    expect(c).toMatch(/\bh-8\b/);
    expect(c).toMatch(/sm:h-10/);
    expect(c).toMatch(/object-contain/);
  });

  it("tamanho mini serve as concessões no cartão de cliente", () => {
    render(<Logo url="https://x/p.png" nome="Rota" tamanho="mini" />);
    expect(screen.getByRole("img", { name: "Rota" }).className).toMatch(/\bh-5\b/);
  });
});
