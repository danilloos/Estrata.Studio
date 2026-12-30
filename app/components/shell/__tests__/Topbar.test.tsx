import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  usePathname: () => "/home",
}));

vi.mock("@/lib/logout", () => ({
  logoutAction: vi.fn(),
  registrarDescarteAction: vi.fn(),
}));

// Mock da action de troca de obra (server action com redirect)
vi.mock("@/lib/obra/actions", () => ({
  setActiveObraIdAction: vi.fn(async () => ({ ok: true as const })),
}));

import { Topbar, type TopbarContext } from "../Topbar";

const CTX: TopbarContext = {
  concessoes: [
    {
      projetoId: "p-1",
      projetoNome: "Cliente Exemplo — ABC",
      ativa: true,
      obras: [
        { id: "o-1", nome: "Recape KM 100-150", codigo: "R1", ativa: true, km: "BR-116/BA km 231,890–235,100" },
        { id: "o-2", nome: "Duplicação KM 200", codigo: "D2", ativa: false },
      ],
    },
    {
      projetoId: "p-2",
      projetoNome: "AutoBAn",
      ativa: false,
      obras: [{ id: "o-3", nome: "Contorno", codigo: "C1", ativa: false }],
    },
  ],
  logoUrl: null,
  tenantNome: "Cliente Exemplo",
  trechoNome: "SP-150 / Km 12,5",
  userInitials: "AM",
  userNome: "Ana Martins",
  userRole: "gestor",
};

// Q-10 (r2): a data do topo é texto renderizado no servidor (fuso do contêiner, UTC) e de novo no navegador.
// Sem fuso fixo, das 21h à meia-noite de Brasília os dois lados diziam dias diferentes: React #418 na hidratação.
describe("Topbar — data igual no servidor e no navegador (Q-10)", () => {
  it("mostra o dia de Brasília mesmo quando o fuso do processo (UTC) já está no dia seguinte", () => {
    const tzAntes = process.env.TZ;
    process.env.TZ = "UTC";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T01:30:00Z")); // 14/12 22:30 em Brasília, 15/12 em UTC
    try {
      const { container } = render(<Topbar context={CTX} />);
      const texto = container.querySelector("[data-topbar-date]")?.textContent ?? "";
      expect(texto).toMatch(/\b14\b/);
      expect(texto).not.toMatch(/\b15\b/);
    } finally {
      vi.useRealTimers();
      if (tzAntes === undefined) delete process.env.TZ;
      else process.env.TZ = tzAntes;
    }
  });
});

describe("Topbar (rework shell 2026-08-23)", () => {
  it("expõe data-topbar no root com papel + borda de dado", () => {
    const { container } = render(<Topbar context={CTX} />);
    const root = container.querySelector("[data-topbar]");
    expect(root).not.toBeNull();
    expect(root?.className).toMatch(/bg-paper/);
    expect(root?.className).toMatch(/border-b/);
    expect(root?.className).toMatch(/border-data/);
  });

  it("ContextSwitcher mostra concessão e obra ativas", () => {
    render(<Topbar context={CTX} />);
    expect(
      screen.getByText("Cliente Exemplo — ABC", { selector: "[data-switcher-concessao]" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Recape KM 100-150", { selector: "[data-switcher-obra]" })
    ).toBeInTheDocument();
  });

  it("abre o menu cascata com concessões agrupadas e obras", () => {
    const { container } = render(<Topbar context={CTX} />);
    fireEvent.click(
      container.querySelector("[data-context-switcher-button]")!
    );
    expect(container.querySelector("[data-switcher-menu]")).toBeInTheDocument();
    expect(screen.getByText("AutoBAn")).toBeInTheDocument();
    expect(screen.getByText("Duplicação KM 200")).toBeInTheDocument();
  });

  it("rodapé do menu tem o link 'Ver obras no mapa' para /obras e fecha o menu ao clicar", () => {
    const { container } = render(<Topbar context={CTX} />);
    fireEvent.click(container.querySelector("[data-context-switcher-button]")!);
    const link = screen.getByRole("link", { name: "Ver obras no mapa" });
    expect(link).toHaveAttribute("href", "/obras?next=%2Fhome");
    fireEvent.click(link);
    expect(container.querySelector("[data-switcher-menu]")).toBeNull();
  });

  it("com uma única obra o menu abre e o link 'Ver obras no mapa' (/obras) é alcançável", () => {
    const unica: TopbarContext = {
      ...CTX,
      concessoes: [{ ...CTX.concessoes[0], obras: [CTX.concessoes[0].obras[0]] }],
    };
    const { container } = render(<Topbar context={unica} />);
    fireEvent.click(container.querySelector("[data-context-switcher-button]")!);
    expect(screen.getByRole("link", { name: "Ver obras no mapa" })).toHaveAttribute("href", "/obras?next=%2Fhome");
  });

  it("trecho permanece no breadcrumb sem truncate", () => {
    const { container } = render(<Topbar context={CTX} />);
    const trecho = container.querySelector("[data-breadcrumb-trecho]");
    expect(trecho?.textContent).toContain("SP-150 / Km 12,5");
    expect(trecho?.className).toMatch(/whitespace-nowrap/);
    expect(trecho?.className).not.toMatch(/truncate/);
  });

  it("avatar do usuário com menu Perfil/Sair (migrou da sidebar)", () => {
    const { container } = render(<Topbar context={CTX} />);
    fireEvent.click(container.querySelector("[data-user-button]")!);
    expect(container.querySelector("[data-user-menu]")).toBeInTheDocument();
    expect(screen.getByText("Meu perfil")).toBeInTheDocument();
    expect(screen.getByText("Sair")).toBeInTheDocument();
  });

  it("role do usuário visível em pt-BR", () => {
    render(<Topbar context={CTX} />);
    expect(screen.getByText("Gestor de Qualidade")).toBeInTheDocument();
  });

  it("T-208: linha do menu mostra o km da primeira faixa; obra sem faixa não ganha a linha", () => {
    const { container } = render(<Topbar context={CTX} />);
    fireEvent.click(container.querySelector("[data-context-switcher-button]")!);
    const com = container.querySelector('[data-switcher-obra-option="o-1"]')!;
    expect(com.querySelector("[data-switcher-obra-km]")).toHaveTextContent("BR-116/BA km 231,890–235,100");
    const sem = container.querySelector('[data-switcher-obra-option="o-2"]')!;
    expect(sem.querySelector("[data-switcher-obra-km]")).toBeNull();
  });
});
