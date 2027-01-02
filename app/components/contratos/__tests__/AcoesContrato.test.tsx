import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/** Painel de serviço novo: o erro do envio anterior não pode reaparecer quando o painel é fechado e aberto de novo. */
const h = vi.hoisted(() => ({ salvar: vi.fn() }));

vi.mock("@/lib/contratos/actions", () => ({
  salvarContratoAction: vi.fn(),
  salvarServicoAction: (fd: FormData) => h.salvar(fd),
  novoPrecoAction: vi.fn(),
  encerrarContratoAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }));

import { NovoServico } from "../AcoesContrato";

beforeEach(() => {
  h.salvar.mockReset().mockResolvedValue({ ok: false, error: "Já existe serviço com este código e aditivo neste contrato." });
});

describe("NovoServico", () => {
  it("fechar o painel apaga o erro do envio anterior", async () => {
    render(<NovoServico contratoId="00000000-0000-0000-0000-0000000000c1" />);
    fireEvent.click(screen.getByRole("button", { name: /novo serviço/i }));
    fireEvent.click(await screen.findByRole("button", { name: /cadastrar serviço/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/já existe serviço/i);

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: /novo serviço/i }));
    await screen.findByRole("button", { name: /cadastrar serviço/i });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
