/**
 * Testes do EmpreiteiraFormPanel (T-61.4 — suite nova; painel convertido do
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
import { EmpreiteiraFormPanel } from "../EmpreiteiraFormPanel";

const createEmpreiteiraAction = vi.fn();
const updateEmpreiteiraAction = vi.fn();
vi.mock("../actions", () => ({
  createEmpreiteiraAction: (prev: unknown, formData: FormData) =>
    createEmpreiteiraAction(prev, formData),
  updateEmpreiteiraAction: (prev: unknown, formData: FormData) =>
    updateEmpreiteiraAction(prev, formData),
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

describe("EmpreiteiraFormPanel", () => {
  beforeEach(() => {
    createEmpreiteiraAction.mockReset();
    updateEmpreiteiraAction.mockReset();
    pushMock.mockReset();
    refreshMock.mockReset();
    createEmpreiteiraAction.mockResolvedValue({ ok: true, id: "novo" });
    updateEmpreiteiraAction.mockResolvedValue({ ok: true, id: "ed-1" });
  });

  it("renderiza form com campo Nome e botão de salvar", () => {
    render(<EmpreiteiraFormPanel />);
    expect(screen.getByTestId("empreiteira-form")).toBeInTheDocument();
    expect(screen.getByTestId("empreiteira-input-nome")).toBeInTheDocument();
    expect(screen.getByTestId("empreiteira-btn-salvar")).toHaveTextContent("Cadastrar");
  });

  it("submit happy-path: action com FormData + redirect pós-sucesso", async () => {
    render(<EmpreiteiraFormPanel />);
    fireEvent.change(screen.getByTestId("empreiteira-input-nome"), {
      target: { value: "Empreiteira Teste" },
    });
    fireEvent.submit(screen.getByTestId("empreiteira-form"));

    await waitFor(() => {
      expect(createEmpreiteiraAction).toHaveBeenCalledTimes(1);
    });
    const fd = createEmpreiteiraAction.mock.calls[0][1] as FormData;
    expect(fd.get("nome")).toBe("Empreiteira Teste");
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/empreiteiras");
      expect(refreshMock).toHaveBeenCalled();
    });
  });

  it("pending: botão desabilita durante o submit e reabilita no fim", async () => {
    let resolveAction: (v: unknown) => void = () => undefined;
    createEmpreiteiraAction.mockReturnValue(
      new Promise((resolve) => {
        resolveAction = resolve;
      })
    );
    render(<EmpreiteiraFormPanel />);
    const btn = screen.getByTestId("empreiteira-btn-salvar");
    expect(btn).not.toBeDisabled();

    fireEvent.submit(screen.getByTestId("empreiteira-form"));
    await waitFor(() => expect(btn).toBeDisabled());
    expect(btn).toHaveTextContent("Salvando…");

    resolveAction({ ok: true, id: "x" });
    await waitFor(() => expect(btn).not.toBeDisabled());
  });

  it("erro da action aparece + NÃO redireciona", async () => {
    createEmpreiteiraAction.mockResolvedValue({
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: { nome: "Campo inválido." },
    });
    render(<EmpreiteiraFormPanel />);
    fireEvent.submit(screen.getByTestId("empreiteira-form"));

    expect(await screen.findByText("Campo inválido.")).toBeInTheDocument();
    expect(screen.getByTestId("empreiteira-form-error")).toHaveTextContent(
      "Verifique os campos."
    );
    expect(pushMock).not.toHaveBeenCalled();
  });
});
