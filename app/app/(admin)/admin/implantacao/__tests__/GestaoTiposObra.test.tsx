import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { GestaoTiposObra } from "../GestaoTiposObra";
import type { TipoObraCliente } from "@/lib/malha/queries";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
}));

const salvarMock = vi.fn();
const arquivarMock = vi.fn();
const criarMock = vi.fn();
vi.mock("@/lib/admin/obra/tipo_actions", () => ({
  salvarTipoObraClienteAction: (...a: unknown[]) => salvarMock(...a),
  arquivarTipoObraClienteAction: (...a: unknown[]) => arquivarMock(...a),
  criarTipoObraClienteAction: (...a: unknown[]) => criarMock(...a),
}));

const tipos: TipoObraCliente[] = [
  { id: "77777777-7777-7777-7777-777777777777", codigo: "viaduto_urbano", nome: "Viaduto urbano", familia: "melhorias" },
];

beforeEach(() => {
  vi.clearAllMocks();
  salvarMock.mockResolvedValue({ ok: true });
  arquivarMock.mockResolvedValue({ ok: true });
});

describe("T-169 f6 GestaoTiposObra (/admin/tipos-obra, §3.3)", () => {
  it("lista os tipos com código, nome e família", () => {
    render(<GestaoTiposObra tipos={tipos} />);
    const tabela = screen.getByTestId("tipos-obra-tabela");
    expect(tabela).toHaveTextContent("viaduto_urbano");
    expect(tabela).toHaveTextContent("Viaduto urbano");
    expect(tabela).toHaveTextContent("Melhorias");
  });

  it("lista vazia mostra convite", () => {
    render(<GestaoTiposObra tipos={[]} />);
    expect(screen.getByText(/Nenhum tipo do cliente cadastrado/)).toBeInTheDocument();
  });

  it("arquivar chama a action (soft-delete) e atualiza a página", async () => {
    render(<GestaoTiposObra tipos={tipos} />);
    fireEvent.click(screen.getByRole("button", { name: "Arquivar tipo Viaduto urbano" }));
    await waitFor(() => expect(arquivarMock).toHaveBeenCalledWith("77777777-7777-7777-7777-777777777777"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("erro ao arquivar aparece com role alert", async () => {
    arquivarMock.mockResolvedValue({ ok: false, error: "Falha ao arquivar o tipo." });
    render(<GestaoTiposObra tipos={tipos} />);
    fireEvent.click(screen.getByRole("button", { name: "Arquivar tipo Viaduto urbano" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Falha ao arquivar o tipo."));
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
