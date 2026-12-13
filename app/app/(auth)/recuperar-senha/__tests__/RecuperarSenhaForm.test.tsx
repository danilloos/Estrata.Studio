import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { RecuperarSenhaForm } from "../RecuperarSenhaForm";

// §Migracao-Neon §3: a recuperação é uma Server Action (token emitido pelo
// app, e-mail pelo Resend). A anti-enumeração vive na action — ela responde
// `ok` tanto para conta existente quanto inexistente.
const solicitar = vi.fn();
vi.mock("@/lib/neon/auth-actions", () => ({
  solicitarRecuperacaoAction: (email: string) => solicitar(email),
}));

describe("RecuperarSenhaForm", () => {
  beforeEach(() => {
    solicitar.mockReset();
    solicitar.mockResolvedValue({ ok: true });
  });

  it("submit vazio mostra erro sem chamar a action", async () => {
    render(<RecuperarSenhaForm />);
    fireEvent.submit(screen.getByRole("button", { name: /enviar link/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Informe o e-mail");
    expect(solicitar).not.toHaveBeenCalled();
  });

  it("submit com e-mail chama a action com o e-mail informado", async () => {
    render(<RecuperarSenhaForm />);
    fireEvent.change(screen.getByLabelText("E-mail"), {
      target: { value: "ana@exemplo.com.br" },
    });
    fireEvent.click(screen.getByRole("button", { name: /enviar link/i }));

    await waitFor(() => expect(solicitar).toHaveBeenCalledTimes(1));
    expect(solicitar).toHaveBeenCalledWith("ana@exemplo.com.br");
  });

  it("mostra sucesso para conta inexistente (a action responde ok — anti-enumeração)", async () => {
    render(<RecuperarSenhaForm />);
    fireEvent.change(screen.getByLabelText("E-mail"), {
      target: { value: "inexistente@exemplo.com.br" },
    });
    fireEvent.click(screen.getByRole("button", { name: /enviar link/i }));

    expect(await screen.findByText(/verifique seu e-mail/i)).toBeInTheDocument();
  });

  it("erro de validação da action aparece como alerta, sem tela de sucesso", async () => {
    solicitar.mockResolvedValueOnce({ ok: false, error: "Informe um e-mail válido." });
    render(<RecuperarSenhaForm />);
    fireEvent.change(screen.getByLabelText("E-mail"), {
      target: { value: "nao-e-email" },
    });
    fireEvent.click(screen.getByRole("button", { name: /enviar link/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Informe um e-mail válido.");
    expect(screen.queryByText(/verifique seu e-mail/i)).not.toBeInTheDocument();
  });

  it("tela de sucesso mostra o e-mail informado", async () => {
    render(<RecuperarSenhaForm />);
    fireEvent.change(screen.getByLabelText("E-mail"), {
      target: { value: "ana@exemplo.com.br" },
    });
    fireEvent.click(screen.getByRole("button", { name: /enviar link/i }));

    await screen.findByText(/verifique seu e-mail/i);
    expect(screen.getByText("ana@exemplo.com.br")).toBeInTheDocument();
  });
});
