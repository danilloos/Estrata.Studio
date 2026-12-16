import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CancelarContaPanel } from "../CancelarContaPanel";

// SPECS §Conta-Cancelamento §3: a action reconfirma a senha, anonimiza e já
// limpou os cookies; a tela só leva o usuário ao login com o aviso.
const cancelar = vi.fn();
vi.mock("@/lib/conta/actions", () => ({
  cancelarContaAction: (senha: string) => cancelar(senha),
}));

const assign = vi.fn();
const locationOriginal = window.location;

function abrirDialogo(senha = "senhaAtual1") {
  fireEvent.change(screen.getByLabelText("Senha atual"), { target: { value: senha } });
  fireEvent.click(screen.getByRole("button", { name: /^cancelar conta$/i }));
}

function confirmar(texto = "CANCELAR") {
  fireEvent.change(screen.getByLabelText(/digite cancelar/i), { target: { value: texto } });
  fireEvent.click(screen.getByRole("button", { name: /cancelar minha conta/i }));
}

describe("CancelarContaPanel", () => {
  beforeEach(() => {
    cancelar.mockReset();
    assign.mockReset();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...locationOriginal, assign },
    });
  });
  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: locationOriginal });
  });

  it("explica o que acontece com os dados", () => {
    render(<CancelarContaPanel />);
    // Texto fiel ao que a anonimização faz (§Conta-Cancelamento): nada de "dados apagados".
    expect(screen.getByText(/nome, e-mail, cargo e setor são removidos da conta/i)).toBeInTheDocument();
    expect(screen.getByText(/como "usuário excluído"/i)).toBeInTheDocument();
    expect(screen.getByText(/histórico de auditoria do cliente mantém os registros já feitos/i)).toBeInTheDocument();
    expect(screen.queryByText(/dados pessoais serão apagados/i)).not.toBeInTheDocument();
    expect(screen.getByText(/mesmo e-mail/i)).toBeInTheDocument();
    expect(screen.getByText(/sem nenhum acesso/i)).toBeInTheDocument();
  });

  it("sem senha atual mostra erro e não abre a confirmação", () => {
    render(<CancelarContaPanel />);
    fireEvent.click(screen.getByRole("button", { name: /^cancelar conta$/i }));
    expect(screen.getByRole("alert")).toHaveTextContent("Informe a senha atual.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("com senha abre a confirmação sem chamar a action ainda", () => {
    render(<CancelarContaPanel />);
    abrirDialogo();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent(/nome, e-mail, cargo e setor são removidos da conta/i);
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/dados pessoais serão apagados/i);
    expect(cancelar).not.toHaveBeenCalled();
  });

  it("confirmando, manda a senha atual e leva ao login com o aviso", async () => {
    cancelar.mockResolvedValue({ ok: true });
    render(<CancelarContaPanel />);
    abrirDialogo("senhaAtual1");
    confirmar();

    await waitFor(() => expect(cancelar).toHaveBeenCalledWith("senhaAtual1"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/login?conta=cancelada"));
  });

  it("palavra de confirmação errada não chama a action", async () => {
    render(<CancelarContaPanel />);
    abrirDialogo();
    confirmar("talvez");

    expect(await screen.findByRole("alert")).toHaveTextContent(/digite cancelar/i);
    expect(cancelar).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("erro da action (senha errada, último admin) aparece como alerta e não navega", async () => {
    cancelar.mockResolvedValue({
      ok: false,
      error:
        "Este é o último administrador que consegue entrar neste cliente. Promova outra pessoa a administrador, ou libere/reenvie o convite de quem já é, antes de cancelar a conta. Nada foi alterado.",
    });
    render(<CancelarContaPanel />);
    abrirDialogo();
    confirmar();

    expect(await screen.findByRole("alert")).toHaveTextContent(/último administrador que consegue entrar/i);
    expect(assign).not.toHaveBeenCalled();
  });
});
