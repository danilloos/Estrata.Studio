import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LoginForm } from "../LoginForm";

// §Migracao-Neon §3: o login é uma Server Action (sessão em cookie HTTP-only).
const signInWithPassword = vi.fn();
vi.mock("@/lib/neon/auth-actions", () => ({
  entrarAction: (email: string, password: string) => signInWithPassword({ email, password }),
}));

describe("LoginForm", () => {
  beforeEach(() => {
    signInWithPassword.mockReset();
  });

  describe("renderização básica", () => {
    it("renderiza inputs com labels associados", () => {
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
      expect(screen.getByLabelText("E-mail")).toHaveAttribute("type", "email");
      expect(screen.getByLabelText("Senha")).toHaveAttribute(
        "type",
        "password"
      );
    });

    it("botão Entrar é type=submit", () => {
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
      const btn = screen.getByRole("button", { name: "Entrar" });
      expect(btn).toHaveAttribute("type", "submit");
    });

    // O texto "SSO Ecorodovias" não existe mais — vira link de recuperação de senha.
    it("mostra link 'Esqueci minha senha' apontando para /recuperar-senha", () => {
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
      const link = screen.getByRole("link", { name: "Esqueci minha senha" });
      expect(link).toHaveAttribute("href", "/recuperar-senha");
    });

    it("mostra link 'Restaurar conta cancelada' apontando para /restaurar-conta (T-181)", () => {
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
      const link = screen.getByRole("link", { name: "Restaurar conta cancelada" });
      expect(link).toHaveAttribute("href", "/restaurar-conta");
    });

    it("não mostra mais o texto SSO Ecorodovias", () => {
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
      expect(screen.queryByText(/SSO Ecorodovias/)).not.toBeInTheDocument();
    });
  });

  describe("validação client-side", () => {
    it("submit com campos vazios mostra erro 'Preencha e-mail e senha'", async () => {
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toMatch(/Preencha e-mail e senha/);
      expect(signInWithPassword).not.toHaveBeenCalled();
    });

    it("submit com só e-mail mostra o mesmo erro", async () => {
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
      fireEvent.change(screen.getByLabelText("E-mail"), {
        target: { value: "a@b.com" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(signInWithPassword).not.toHaveBeenCalled();
    });
  });

  describe("fluxo de signIn", () => {
    it("credenciais corretas dispara signInWithPassword + onLoggedIn", async () => {
      signInWithPassword.mockResolvedValueOnce({ ok: true });
      const onLoggedIn = vi.fn();
      render(<LoginForm nextPath="/home" onLoggedIn={onLoggedIn} />);

      fireEvent.change(screen.getByLabelText("E-mail"), {
        target: { value: "ana@x.com" },
      });
      fireEvent.change(screen.getByLabelText("Senha"), {
        target: { value: "senha123" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

      // Aguarda microtask do await interno
      await vi.waitFor(() => {
        expect(signInWithPassword).toHaveBeenCalledWith({
          email: "ana@x.com",
          password: "senha123",
        });
      });
      await vi.waitFor(() => {
        expect(onLoggedIn).toHaveBeenCalled();
      });
    });

    it("Master Admin: onLoggedIn recebe escolherCliente = true (T-209)", async () => {
      signInWithPassword.mockResolvedValueOnce({ ok: true, escolherCliente: true });
      const onLoggedIn = vi.fn();
      render(<LoginForm nextPath="/home" onLoggedIn={onLoggedIn} />);
      fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "m@vdc.test" } });
      fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha123" } });
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
      await vi.waitFor(() => expect(onLoggedIn).toHaveBeenCalledWith(true));
    });

    it("usuário comum: onLoggedIn recebe false (T-209)", async () => {
      signInWithPassword.mockResolvedValueOnce({ ok: true, escolherCliente: false });
      const onLoggedIn = vi.fn();
      render(<LoginForm nextPath="/home" onLoggedIn={onLoggedIn} />);
      fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "x@cli.test" } });
      fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha123" } });
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
      await vi.waitFor(() => expect(onLoggedIn).toHaveBeenCalledWith(false));
    });

    it("credencial recusada mostra a mensagem pt-BR da action", async () => {
      signInWithPassword.mockResolvedValueOnce({ ok: false, error: "E-mail ou senha incorretos." });
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);

      fireEvent.change(screen.getByLabelText("E-mail"), {
        target: { value: "x@y.com" },
      });
      fireEvent.change(screen.getByLabelText("Senha"), {
        target: { value: "wrong" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toMatch(/E-mail ou senha incorretos/);
    });

    it("outro erro da action é exibido como veio", async () => {
      signInWithPassword.mockResolvedValueOnce({ ok: false, error: "Email not confirmed" });
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);

      fireEvent.change(screen.getByLabelText("E-mail"), {
        target: { value: "x@y.com" },
      });
      fireEvent.change(screen.getByLabelText("Senha"), {
        target: { value: "abc" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

      expect(await screen.findByText(/Email not confirmed/)).toBeInTheDocument();
    });

    it("onLoggedIn NÃO é chamado quando signIn falha", async () => {
      signInWithPassword.mockResolvedValueOnce({ ok: false, error: "E-mail ou senha incorretos." });
      const onLoggedIn = vi.fn();
      render(<LoginForm nextPath="/home" onLoggedIn={onLoggedIn} />);

      fireEvent.change(screen.getByLabelText("E-mail"), {
        target: { value: "x@y.com" },
      });
      fireEvent.change(screen.getByLabelText("Senha"), {
        target: { value: "abc" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

      await vi.waitFor(() =>
        expect(signInWithPassword).toHaveBeenCalled()
      );
      // onLoggedIn nunca deve disparar
      expect(onLoggedIn).not.toHaveBeenCalled();
    });
  });

  describe("a11y", () => {
    it("label tem htmlFor apontando pro input", () => {
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
      const emailInput = screen.getByLabelText("E-mail");
      const emailLabel = document.querySelector(
        'label[for="login-email"]'
      ) as HTMLLabelElement;
      expect(emailLabel.htmlFor).toBe("login-email");
      expect(emailInput.id).toBe("login-email");

      const passwordInput = screen.getByLabelText("Senha");
      const passwordLabel = document.querySelector(
        'label[for="login-password"]'
      ) as HTMLLabelElement;
      expect(passwordLabel.htmlFor).toBe("login-password");
      expect(passwordInput.id).toBe("login-password");
    });

    it("input de senha tem autocomplete current-password", () => {
      render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
      expect(screen.getByLabelText("Senha")).toHaveAttribute(
        "autocomplete",
        "current-password"
      );
    });
  });
});
