import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
}));

import { TarefasAbas } from "../TarefasAbas";

describe("TarefasAbas (T-275 M2)", () => {
  beforeEach(() => pushMock.mockClear());

  it("mostra as duas abas e marca a ativa", () => {
    render(
      <TarefasAbas aba="pendencias">
        <p>conteudo</p>
      </TarefasAbas>
    );
    expect(screen.getByRole("tab", { name: "Minhas" })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tab", { name: "Pendências da obra" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("conteudo");
  });

  it("aba Minhas ativa por padrão no valor recebido", () => {
    render(
      <TarefasAbas aba="minhas">
        <p>x</p>
      </TarefasAbas>
    );
    expect(screen.getByRole("tab", { name: "Minhas" })).toHaveAttribute("aria-selected", "true");
  });

  it("clicar em Pendências da obra põe ?aba=pendencias na URL", () => {
    render(
      <TarefasAbas aba="minhas">
        <p>x</p>
      </TarefasAbas>
    );
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Pendências da obra" }), { button: 0 });
    expect(pushMock).toHaveBeenCalledWith("/minhas-tarefas?aba=pendencias");
  });

  it("clicar em Minhas volta para /minhas-tarefas", () => {
    render(
      <TarefasAbas aba="pendencias">
        <p>x</p>
      </TarefasAbas>
    );
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Minhas" }), { button: 0 });
    expect(pushMock).toHaveBeenCalledWith("/minhas-tarefas");
  });
});
