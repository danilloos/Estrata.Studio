import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/fichas" }));
vi.mock("@/lib/logout", () => ({ logoutAction: vi.fn(), registrarDescarteAction: vi.fn() }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn(async () => ({ ok: true as const })) }));

import { Topbar, type TopbarContext } from "../Topbar";

/**
 * DECISÃO-374: o laboratório trabalha sem obra ativa. A barra mostra só o nome do cliente (sem o seletor de obra, sem
 * "Nenhuma obra escolhida" e sem o traço do trecho); o resto (sincronia, data, busca, usuário) fica. Outros papéis não mudam.
 */
const CTX: TopbarContext = {
  concessoes: [],
  logoUrl: null,
  tenantNome: "Cliente Exemplo",
  trechoNome: null,
  userInitials: "LA",
  userNome: "Lab Um",
  userRole: "laboratorio",
};

describe("Topbar — laboratório (sem obra ativa)", () => {
  it("só o nome do cliente: sem seletor de obra nem 'Nenhuma obra escolhida'", () => {
    const { container } = render(<Topbar context={{ ...CTX, soLaboratorio: true }} />);
    expect(container.querySelector("[data-context-switcher-button]")).toBeNull();
    expect(screen.queryByText("Nenhuma obra escolhida")).toBeNull();
    expect(container.querySelector("[data-breadcrumb-trecho]")).toBeNull();
    expect(screen.getByTestId("topbar-cliente").textContent).toContain("Cliente Exemplo");
  });

  it("mantém sincronia, data, busca e usuário", async () => {
    const { container } = render(<Topbar context={{ ...CTX, soLaboratorio: true }} />);
    expect(container.querySelector("[data-topbar-date]")).not.toBeNull();
    expect(container.querySelector("[data-command-palette-trigger]")).not.toBeNull();
    expect(container.querySelector("[data-user-button]")).not.toBeNull();
    expect(await screen.findByText("Sincronizado")).toBeInTheDocument();
  });

  it("sem o botão de administração (⚙) para o laboratório; outros papéis o mantêm", () => {
    const { container, rerender } = render(<Topbar context={{ ...CTX, soLaboratorio: true }} />);
    expect(container.querySelector("[data-admin-link]")).toBeNull();
    rerender(<Topbar context={{ ...CTX, userRole: "gestor" }} />);
    expect(container.querySelector("[data-admin-link]")).not.toBeNull();
  });

  it("outros papéis: seletor de obra e traço do trecho como antes", () => {
    const { container } = render(<Topbar context={{ ...CTX, userRole: "gestor" }} />);
    expect(container.querySelector("[data-context-switcher-button]")).not.toBeNull();
    expect(container.querySelector("[data-breadcrumb-trecho]")).not.toBeNull();
    expect(screen.queryByTestId("topbar-cliente")).toBeNull();
  });
});
