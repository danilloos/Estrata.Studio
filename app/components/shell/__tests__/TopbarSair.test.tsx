import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ sair: vi.fn(async (_userId?: string | null) => undefined) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/home" }));
vi.mock("@/lib/offline/logout", () => ({ sairManual: h.sair }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn(async () => ({ ok: true as const })) }));

import { Topbar, type TopbarContext } from "../Topbar";

const CTX: TopbarContext = {
  concessoes: [],
  logoUrl: null,
  tenantNome: "Cliente Exemplo",
  trechoNome: null,
  userInitials: "AM",
  userNome: "Ana Martins",
  userRole: "gestor",
  userId: "u-ana",
};

beforeEach(() => h.sair.mockClear());

describe("Topbar — 'Sair' leva o id do usuário da sessão (rascunho só dele)", () => {
  it("passa o userId do contexto que o servidor montou", async () => {
    const { container } = render(<Topbar context={CTX} />);
    fireEvent.click(container.querySelector("[data-user-button]")!);
    fireEvent.click(screen.getByText("Sair"));
    await waitFor(() => expect(h.sair).toHaveBeenCalledWith("u-ana"));
  });
});
