import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ sair: vi.fn(async (_userId?: string | null) => undefined) }));
vi.mock("@/lib/offline/logout", () => ({ sairManual: h.sair }));

import { CabecalhoObras } from "../CabecalhoObras";

const MARCA = { tenantNome: "Concessionária Exemplo", tenantLogoUrl: null, concessoes: [] };

beforeEach(() => h.sair.mockClear());

describe("CabecalhoObras — 'Sair' leva o id do usuário da sessão (rascunho só dele)", () => {
  it("passa o userId que o servidor entregou à casca da tela", async () => {
    render(<CabecalhoObras titulo="X" marca={MARCA} concessaoId={null} userEmail="ana@x.com" userId="u-ana" />);
    fireEvent.click(screen.getByRole("button", { name: "Conta de ana@x.com" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sair" }));
    await waitFor(() => expect(h.sair).toHaveBeenCalledWith("u-ana"));
  });
});
