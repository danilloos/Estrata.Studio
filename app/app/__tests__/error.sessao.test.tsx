import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const { default: ErroDaRaiz } = await import("../error");

describe("app/error.tsx — server action sem sessão que estourou até o limite de erro", () => {
  it("mostra o aviso de sessão expirada, não o 'Algo deu errado' genérico", () => {
    render(<ErroDaRaiz error={new Error("An unexpected response was received from the server.")} reset={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Sua sessão expirou");
    expect(screen.getByRole("link", { name: "Entrar de novo" })).toBeInTheDocument();
    expect(screen.queryByText("Algo deu errado")).not.toBeInTheDocument();
  });

  it("outro erro segue com a tela de erro de sempre", () => {
    render(<ErroDaRaiz error={new Error("boom")} reset={() => {}} />);
    expect(screen.getByText("Algo deu errado")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Entrar de novo" })).not.toBeInTheDocument();
  });
});
