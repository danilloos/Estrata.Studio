import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TrocarSenhaPanel } from "../TrocarSenhaPanel";

// §Migracao-Neon §3: a senha atual é conferida pelo Neon Auth dentro da
// Server Action (`/change-password`), que também revoga as outras sessões.
const trocarSenha = vi.fn();
vi.mock("@/lib/neon/auth-actions", () => ({
  trocarSenhaAction: (atual: string, nova: string) => trocarSenha(atual, nova),
}));

function preencher(atual: string, nova: string, confirmacao: string) {
  fireEvent.change(screen.getByLabelText("Senha atual"), { target: { value: atual } });
  fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: nova } });
  fireEvent.change(screen.getByLabelText("Confirmar nova senha"), {
    target: { value: confirmacao },
  });
  fireEvent.click(screen.getByRole("button", { name: /salvar nova senha/i }));
}

describe("TrocarSenhaPanel", () => {
  beforeEach(() => {
    trocarSenha.mockReset();
  });

  it("manda senha atual e nova para a action e confirma na tela", async () => {
    trocarSenha.mockResolvedValue({ ok: true });
    render(<TrocarSenhaPanel />);

    preencher("senhaAtual1", "senhaNova1", "senhaNova1");

    await waitFor(() => expect(trocarSenha).toHaveBeenCalledWith("senhaAtual1", "senhaNova1"));
    expect(await screen.findByText("Senha alterada.")).toBeInTheDocument();
  });

  it("senha atual incorreta (recusada pela action) mostra o erro", async () => {
    trocarSenha.mockResolvedValue({ ok: false, error: "Senha atual incorreta." });
    render(<TrocarSenhaPanel />);

    preencher("senhaErrada", "senhaNova1", "senhaNova1");

    expect(await screen.findByRole("alert")).toHaveTextContent("Senha atual incorreta");
    expect(trocarSenha).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Senha alterada.")).not.toBeInTheDocument();
  });

  it("nova senha curta bloqueia antes de qualquer chamada", async () => {
    render(<TrocarSenhaPanel />);

    preencher("senhaAtual1", "123", "123");

    expect(await screen.findByRole("alert")).toHaveTextContent(/pelo menos 8/i);
    expect(trocarSenha).not.toHaveBeenCalled();
  });

  it("confirmação diferente bloqueia antes de qualquer chamada", async () => {
    render(<TrocarSenhaPanel />);

    preencher("senhaAtual1", "senhaNova1", "outraSenha1");

    expect(await screen.findByRole("alert")).toHaveTextContent(/não coincidem/i);
    expect(trocarSenha).not.toHaveBeenCalled();
  });
});
