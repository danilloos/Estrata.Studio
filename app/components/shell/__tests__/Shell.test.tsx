import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Shell } from "../Shell";

/**
 * Testes do Shell responsivo (T-65) — drawer da Sidebar <lg.
 *
 * O breakpoint real (classes lg:) não é simulável em jsdom (sem media
 * queries aplicadas); o que se testa é a MÁQUINA DE ESTADO do drawer:
 * overlay+hambúrguer existem, abrir fecha por overlay e por clique em
 * nav-item (contrato do Shell com Sidebar/Topbar via props).
 */

vi.mock("next/navigation", () => ({
  usePathname: () => "/home",
  // T-159 fatia 3: o Shell agora monta a CommandPalette, que usa useRouter
  // — mesma lição do TarefaModal (mock de next/navigation precisa cobrir
  // tudo que a árvore renderizada consome).
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/lib/logout", () => ({
  logoutAction: vi.fn(),
  registrarDescarteAction: vi.fn(),
}));

// Rework shell 2026-08-23: sidebar só nav; contexto (cascata+usuário) na topbar.
const SIDEBAR = {
  tarefasCount: 0,
  papel: "gestor",
};

const TOPBAR = {
  concessoes: [
    {
      projetoId: "p-1",
      projetoNome: "Cliente Exemplo — ABC",
      ativa: true,
      obras: [
        { id: "o-1", nome: "Recape KM 100-150", codigo: "R1", ativa: true },
        { id: "o-2", nome: "Duplicação KM 200", codigo: "D2", ativa: false },
      ],
    },
  ],
  logoUrl: null,
  tenantNome: "Cliente Exemplo",
  trechoNome: null,
  userInitials: "AM",
  userNome: "Ana Martins",
  userRole: "gestor",
};

describe("Shell — drawer mobile (T-65)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fechado por default: sem overlay, sidebar marcada fechada", () => {
    render(
      <Shell sidebar={SIDEBAR} topbar={TOPBAR}>
        <p>conteúdo</p>
      </Shell>
    );
    expect(document.querySelector("[data-drawer-overlay]")).toBeNull();
    expect(screen.getByRole("complementary")).toHaveAttribute(
      "data-drawer-open",
      "false"
    );
  });

  it("hambúrguer abre: overlay aparece e sidebar marca aberta", () => {
    render(
      <Shell sidebar={SIDEBAR} topbar={TOPBAR}>
        <p>conteúdo</p>
      </Shell>
    );
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu de navegação" }));
    expect(document.querySelector("[data-drawer-overlay]")).toBeInTheDocument();
    expect(screen.getByRole("complementary")).toHaveAttribute(
      "data-drawer-open",
      "true"
    );
  });

  it("clique no overlay fecha o drawer", () => {
    render(
      <Shell sidebar={SIDEBAR} topbar={TOPBAR}>
        <p>conteúdo</p>
      </Shell>
    );
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu de navegação" }));
    fireEvent.click(document.querySelector("[data-drawer-overlay]")!);
    expect(document.querySelector("[data-drawer-overlay]")).toBeNull();
    expect(screen.getByRole("complementary")).toHaveAttribute(
      "data-drawer-open",
      "false"
    );
  });

  it("clique em nav-item fecha o drawer (navegação no mobile)", () => {
    render(
      <Shell sidebar={SIDEBAR} topbar={TOPBAR}>
        <p>conteúdo</p>
      </Shell>
    );
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu de navegação" }));
    // T-275: "Usinagem" vive no grupo "Usina", colapsado por default quando o item ativo
    // (pathname="/home") está em outro grupo.
    fireEvent.click(screen.getByText("Usina"));
    fireEvent.click(screen.getByText("Usinagem"));
    expect(document.querySelector("[data-drawer-overlay]")).toBeNull();
    expect(screen.getByRole("complementary")).toHaveAttribute(
      "data-drawer-open",
      "false"
    );
  });

  it("hambúrguer existe com rótulo acessível", () => {
    render(
      <Shell sidebar={SIDEBAR} topbar={TOPBAR}>
        <p>conteúdo</p>
      </Shell>
    );
    expect(
      screen.getByRole("button", { name: "Abrir menu de navegação" })
    ).toBeInTheDocument();
  });
});

describe("Shell — barra inferior (T-275 M4)", () => {
  it("apontador (1 destino): barra inferior, sem hambúrguer", () => {
    render(
      <Shell sidebar={{ ...SIDEBAR, papel: "apontador" }} topbar={TOPBAR}>
        <p>conteúdo</p>
      </Shell>
    );
    expect(screen.getByRole("navigation", { name: "Navegação principal" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abrir menu de navegação" })).toBeNull();
    expect(screen.getByRole("complementary").className).toContain("max-lg:hidden");
  });

  it("fiscal da usina (3 destinos): barra inferior com 3 links", () => {
    render(
      <Shell sidebar={{ ...SIDEBAR, papel: "fiscal_usina" }} topbar={TOPBAR}>
        <p>conteúdo</p>
      </Shell>
    );
    const nav = screen.getByRole("navigation", { name: "Navegação principal" });
    expect(nav.querySelectorAll("a")).toHaveLength(3);
  });

  it("operador e gestor: sem barra, com hambúrguer", () => {
    for (const papel of ["operador", "gestor"]) {
      const { unmount } = render(
        <Shell sidebar={{ ...SIDEBAR, papel }} topbar={TOPBAR}>
          <p>conteúdo</p>
        </Shell>
      );
      expect(screen.queryByRole("navigation", { name: "Navegação principal" })).toBeNull();
      expect(screen.getByRole("button", { name: "Abrir menu de navegação" })).toBeInTheDocument();
      unmount();
    }
  });

  it("o conteúdo ganha padding da altura da barra só quando ela existe", () => {
    const { container, unmount } = render(
      <Shell sidebar={{ ...SIDEBAR, papel: "apontador" }} topbar={TOPBAR}>
        <p>conteúdo</p>
      </Shell>
    );
    expect(container.innerHTML).toContain("pb-[calc(56px+env(safe-area-inset-bottom))]");
    unmount();
    const { container: c2 } = render(
      <Shell sidebar={SIDEBAR} topbar={TOPBAR}>
        <p>conteúdo</p>
      </Shell>
    );
    expect(c2.innerHTML).not.toContain("safe-area-inset-bottom");
  });
});
