/**
 * Testes do FornecedorFormPanel (T-61.4 — suite nova; painel convertido do
 * useActionState inexistente no React 18 para handler direto).
 *
 * Cobertura:
 *   - renderização básica
 *   - submit happy-path: action com FormData + redirect pós-sucesso
 *   - pending desabilita o botão durante o submit
 *   - fieldErrors do state aparecem + erro NÃO redireciona
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { FornecedorFormPanel } from "../FornecedorFormPanel";

const createFornecedorAction = vi.fn();
const updateFornecedorAction = vi.fn();
vi.mock("../actions", () => ({
  createFornecedorAction: (prev: unknown, formData: FormData) =>
    createFornecedorAction(prev, formData),
  updateFornecedorAction: (prev: unknown, formData: FormData) =>
    updateFornecedorAction(prev, formData),
}));

const pushMock = vi.fn();
const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
}));

vi.mock("@/lib/hooks/useBuscaCnpj", () => ({
  useBuscaCnpj: () => ({
    cnpjInput: "",
    setCnpjInput: vi.fn(),
    buscando: false,
    buscaErro: null,
    buscaAlerta: null,
    dadosSnap: "{}",
    handleBuscarCnpj: vi.fn(),
  }),
}));

describe("FornecedorFormPanel", () => {
  beforeEach(() => {
    createFornecedorAction.mockReset();
    updateFornecedorAction.mockReset();
    pushMock.mockReset();
    refreshMock.mockReset();
    createFornecedorAction.mockResolvedValue({ ok: true, id: "novo" });
    updateFornecedorAction.mockResolvedValue({ ok: true, id: "ed-1" });
  });

  it("renderiza form com campo Nome e botão de salvar", () => {
    render(<FornecedorFormPanel />);
    expect(screen.getByTestId("fornecedor-form")).toBeInTheDocument();
    expect(screen.getByTestId("fornecedor-input-nome")).toBeInTheDocument();
    expect(screen.getByTestId("fornecedor-btn-salvar")).toHaveTextContent("Cadastrar");
  });

  it("a caixa de homologação só existe para o administrador e vem marcada ao criar", () => {
    const { unmount } = render(<FornecedorFormPanel />);
    expect(screen.queryByLabelText("Homologado para ligante e emulsão")).toBeNull();
    unmount();
    render(<FornecedorFormPanel podeHomologar />);
    expect(screen.getByLabelText("Homologado para ligante e emulsão")).toBeChecked();
  });

  it("submit happy-path: action com FormData + redirect pós-sucesso", async () => {
    render(<FornecedorFormPanel />);
    fireEvent.change(screen.getByTestId("fornecedor-input-nome"), {
      target: { value: "Fornecedor Teste" },
    });
    fireEvent.submit(screen.getByTestId("fornecedor-form"));

    await waitFor(() => {
      expect(createFornecedorAction).toHaveBeenCalledTimes(1);
    });
    const fd = createFornecedorAction.mock.calls[0][1] as FormData;
    expect(fd.get("nome")).toBe("Fornecedor Teste");
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/fornecedores");
      expect(refreshMock).toHaveBeenCalled();
    });
  });

  it("pending: botão desabilita durante o submit e reabilita no fim", async () => {
    let resolveAction: (v: unknown) => void = () => undefined;
    createFornecedorAction.mockReturnValue(
      new Promise((resolve) => {
        resolveAction = resolve;
      })
    );
    render(<FornecedorFormPanel />);
    const btn = screen.getByTestId("fornecedor-btn-salvar");
    expect(btn).not.toBeDisabled();

    fireEvent.submit(screen.getByTestId("fornecedor-form"));
    await waitFor(() => expect(btn).toBeDisabled());
    expect(btn).toHaveTextContent("Salvando…");

    resolveAction({ ok: true, id: "x" });
    await waitFor(() => expect(btn).not.toBeDisabled());
  });

  it("erro da action aparece + NÃO redireciona", async () => {
    createFornecedorAction.mockResolvedValue({
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: { nome: "Campo inválido." },
    });
    render(<FornecedorFormPanel />);
    fireEvent.submit(screen.getByTestId("fornecedor-form"));

    expect(await screen.findByText("Campo inválido.")).toBeInTheDocument();
    expect(screen.getByTestId("fornecedor-form-error")).toHaveTextContent(
      "Verifique os campos."
    );
    expect(pushMock).not.toHaveBeenCalled();
  });
});
