/**
 * T-203 — Enter no login antes da hidratação fazia submit nativo (GET sem
 * action): a página recarregava em branco e a senha ia para a URL. Com o botão
 * de envio desabilitado no HTML do servidor, o navegador ignora o Enter até o
 * React assumir o formulário.
 */
import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen } from "@testing-library/react";
import { LoginForm } from "../LoginForm";

vi.mock("@/lib/neon/auth-actions", () => ({ entrarAction: vi.fn() }));

describe("LoginForm — antes da hidratação (T-203)", () => {
  it("o HTML do servidor traz o botão Entrar desabilitado", () => {
    const html = renderToString(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
    expect(html).toMatch(/<button[^>]*data-submit-button[^>]*disabled/);
  });

  it("depois de hidratado, o botão Entrar fica habilitado", () => {
    render(<LoginForm nextPath="/home" onLoggedIn={() => {}} />);
    expect(screen.getByRole("button", { name: "Entrar" })).not.toBeDisabled();
  });
});
