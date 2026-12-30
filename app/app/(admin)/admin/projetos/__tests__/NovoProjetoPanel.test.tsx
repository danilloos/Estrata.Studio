import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NovoProjetoPanel } from "../NovoProjetoPanel";

const criarProjetoActionMock = vi.fn();
vi.mock("@/lib/admin/obra/actions", () => ({
  criarProjetoAction: (input: unknown) => criarProjetoActionMock(input),
}));

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

describe("NovoProjetoPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    criarProjetoActionMock.mockResolvedValue({ ok: true });
  });

  it("começa colapsado, só com o botão 'Novo projeto'", () => {
    render(<NovoProjetoPanel />);
    expect(screen.getByRole("button", { name: "+ Novo projeto" })).toBeInTheDocument();
    expect(screen.queryByText("Nome")).not.toBeInTheDocument();
  });

  it("abre o formulário ao clicar em 'Novo projeto'", () => {
    render(<NovoProjetoPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo projeto" }));
    expect(screen.getByText("Nome")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Criar projeto" })).toBeInTheDocument();
  });

  it("Cancelar fecha o formulário sem submeter", () => {
    render(<NovoProjetoPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo projeto" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText("Nome")).not.toBeInTheDocument();
    expect(criarProjetoActionMock).not.toHaveBeenCalled();
  });

  it("em submit válido chama a action com os campos preenchidos", async () => {
    render(<NovoProjetoPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo projeto" }));

    const nomeInput = screen.getByText("Nome").parentElement!.querySelector("input")!;
    fireEvent.change(nomeInput, { target: { value: "Rodovia X" } });
    const codigoInput = screen.getByText("Código").parentElement!.querySelector("input")!;
    fireEvent.change(codigoInput, { target: { value: "RX-01" } });

    fireEvent.click(screen.getByRole("button", { name: "Criar projeto" }));

    await waitFor(() => {
      expect(criarProjetoActionMock).toHaveBeenCalledWith({
        nome: "Rodovia X",
        codigo: "RX-01",
        status: "ativo",
      });
    });
  });

  it("em sucesso limpa os campos, fecha o painel e chama router.refresh", async () => {
    render(<NovoProjetoPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo projeto" }));
    const nomeInput = screen.getByText("Nome").parentElement!.querySelector("input")!;
    fireEvent.change(nomeInput, { target: { value: "Rodovia X" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar projeto" }));

    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText("Nome")).not.toBeInTheDocument();
  });

  it("em erro do server mantém o painel aberto e mostra a mensagem", async () => {
    criarProjetoActionMock.mockResolvedValueOnce({
      ok: false,
      error: "Já existe um projeto com este código no tenant.",
      fieldErrors: { codigo: "Código já em uso." },
    });
    render(<NovoProjetoPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo projeto" }));
    const nomeInput = screen.getByText("Nome").parentElement!.querySelector("input")!;
    fireEvent.change(nomeInput, { target: { value: "Rodovia X" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar projeto" }));

    await waitFor(() => {
      expect(
        screen.getByText("Já existe um projeto com este código no tenant.")
      ).toBeInTheDocument();
    });
    expect(screen.getByText("Código já em uso.")).toBeInTheDocument();
    expect(refreshMock).not.toHaveBeenCalled();
    expect(screen.getByText("Nome")).toBeInTheDocument();
  });

  // Q-08 (r2): nome repetido aparece só no campo, não também acima dos botões.
  it("nome repetido: a frase aparece uma vez só (no campo)", async () => {
    const msg = "Já existe um projeto com este nome neste cliente. Escolha outro nome.";
    criarProjetoActionMock.mockResolvedValueOnce({ ok: false, error: msg, fieldErrors: { nome: msg } });
    render(<NovoProjetoPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo projeto" }));
    const nomeInput = screen.getByText("Nome").parentElement!.querySelector("input")!;
    fireEvent.change(nomeInput, { target: { value: "Projeto Alfa" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar projeto" }));

    await waitFor(() => expect(screen.getAllByText(msg)).toHaveLength(1));
  });
});
