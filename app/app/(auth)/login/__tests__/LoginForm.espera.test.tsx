import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { LoginForm } from "../LoginForm";

const entrar = vi.fn();
vi.mock("@/lib/neon/auth-actions", () => ({
  entrarAction: (email: string, password: string) => entrar({ email, password }),
}));

async function preencherEEnviar() {
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "ana@exemplo.com.br" } });
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "errada" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
  });
}

describe("LoginForm — espera crescente e serviço de login fora do ar", () => {
  beforeEach(() => {
    entrar.mockReset();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("com espera: mostra a frase, segura o botão e o devolve sozinho quando o tempo passa (sem recarregar)", async () => {
    entrar.mockResolvedValue({ ok: false, error: "E-mail ou senha incorretos. Tente de novo em 5 segundos.", esperaS: 5 });
    render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
    await act(async () => {});

    await preencherEEnviar();

    expect(screen.getByRole("alert")).toHaveTextContent("Tente de novo em 5 segundos.");
    expect(screen.getByRole("button", { name: /Entrar/ })).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(screen.getByRole("button", { name: /Entrar/ })).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("senha errada sem espera: só a frase de sempre e o botão segue livre", async () => {
    entrar.mockResolvedValue({ ok: false, error: "E-mail ou senha incorretos." });
    render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
    await act(async () => {});

    await preencherEEnviar();

    expect(screen.getByRole("alert")).toHaveTextContent("E-mail ou senha incorretos.");
    expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled();
  });

  it("a action lança (queda do serviço): mensagem em português e o botão volta, sem ficar girando", async () => {
    entrar.mockRejectedValue(new Error("An unexpected response was received from the server."));
    render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
    await act(async () => {});

    await preencherEEnviar();

    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível entrar agora. Tente de novo em alguns segundos.");
    expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled();
  });
});
