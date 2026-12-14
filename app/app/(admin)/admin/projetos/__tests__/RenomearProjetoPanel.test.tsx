import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { RenomearProjetoPanel } from "../RenomearProjetoPanel";

const renomearMock = vi.fn();
vi.mock("@/lib/admin/obra/actions", () => ({
  renomearProjetoAction: (id: string, input: unknown) => renomearMock(id, input),
}));

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));

const ID = "33333333-3333-4333-8333-333333333333";

describe("RenomearProjetoPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    renomearMock.mockResolvedValue({ ok: true });
  });

  it("quem não pode administrar não vê o botão", () => {
    render(<RenomearProjetoPanel projetoId={ID} nomeAtual="Rodovias Modelo" pode={false} />);
    expect(screen.queryByRole("button", { name: "Renomear" })).toBeNull();
  });

  it("quem pode vê o botão; o painel abre com o nome atual, Salvar nome e Cancelar", () => {
    render(<RenomearProjetoPanel projetoId={ID} nomeAtual="Rodovias Modelo" pode />);
    fireEvent.click(screen.getByRole("button", { name: "Renomear" }));
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("Rodovias Modelo");
    expect(screen.getByRole("button", { name: "Salvar nome" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
  });

  it("Cancelar fecha sem chamar a action", () => {
    render(<RenomearProjetoPanel projetoId={ID} nomeAtual="Rodovias Modelo" pode />);
    fireEvent.click(screen.getByRole("button", { name: "Renomear" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByLabelText("Nome")).toBeNull();
    expect(renomearMock).not.toHaveBeenCalled();
  });

  it("Salvar nome chama a action com o id e o novo nome, fecha e atualiza a tela", async () => {
    render(<RenomearProjetoPanel projetoId={ID} nomeAtual="Rodovias Modelo" pode />);
    fireEvent.click(screen.getByRole("button", { name: "Renomear" }));
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Rodovias Exemplo" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    await waitFor(() => expect(renomearMock).toHaveBeenCalledWith(ID, { nome: "Rodovias Exemplo" }));
    await waitFor(() => expect(screen.queryByLabelText("Nome")).toBeNull());
    expect(refreshMock).toHaveBeenCalled();
  });

  it("nome repetido: mostra a mensagem no campo e mantém o painel aberto", async () => {
    const msg = "Já existe um projeto com este nome neste cliente. Escolha outro nome.";
    renomearMock.mockResolvedValue({ ok: false, error: msg, fieldErrors: { nome: msg } });
    render(<RenomearProjetoPanel projetoId={ID} nomeAtual="Rodovias Modelo" pode />);
    fireEvent.click(screen.getByRole("button", { name: "Renomear" }));
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Outro" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    expect(await screen.findByText(msg)).toBeInTheDocument();
    expect(screen.getByLabelText("Nome")).toBeInTheDocument();
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
