import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { RestaurarContaForm } from "../RestaurarContaForm";

// SPECS §Conta-Cancelamento §5: a action responde sempre ok para os caminhos
// de conta (anti-enumeração) — a tela mostra sempre a mesma mensagem.
const solicitar = vi.fn();
vi.mock("@/lib/conta/actions", () => ({
  solicitarRestauracaoAction: (email: string) => solicitar(email),
}));

const MENSAGEM =
  "Se houver uma conta cancelada com este e-mail, enviamos um link para restaurá-la.";

function enviar(email: string) {
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar link" }));
}

describe("RestaurarContaForm", () => {
  beforeEach(() => {
    solicitar.mockReset();
    solicitar.mockResolvedValue({ ok: true });
  });

  it("submit vazio mostra erro sem chamar a action", async () => {
    render(<RestaurarContaForm />);
    fireEvent.click(screen.getByRole("button", { name: "Enviar link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Informe o e-mail.");
    expect(solicitar).not.toHaveBeenCalled();
  });

  it("chama a action com o e-mail e mostra sempre a mesma mensagem", async () => {
    render(<RestaurarContaForm />);
    enviar("ana@exemplo.com.br");

    await waitFor(() => expect(solicitar).toHaveBeenCalledWith("ana@exemplo.com.br"));
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(MENSAGEM);
  });

  it("erro de validação da action vira alerta, sem a mensagem de sucesso", async () => {
    solicitar.mockResolvedValue({ ok: false, error: "Informe um e-mail válido." });
    render(<RestaurarContaForm />);
    enviar("nao-e-email");

    expect(await screen.findByRole("alert")).toHaveTextContent("Informe um e-mail válido.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("tem link de volta ao login", () => {
    render(<RestaurarContaForm />);
    expect(screen.getByRole("link", { name: /voltar ao login/i })).toHaveAttribute("href", "/login");
  });
});
