import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EmptyState } from "../EmptyState";
import { Skeleton, SkeletonTableRows } from "../Skeleton";
import { ErrorState } from "../ErrorState";

describe("EmptyState", () => {
  it("renderiza título, descrição e ação", () => {
    render(
      <EmptyState
        titulo="Nenhuma ficha ainda"
        descricao="Crie a partir de um modelo normativo."
        acao={<button>Nova ficha</button>}
      />
    );
    expect(screen.getByText("Nenhuma ficha ainda")).toBeInTheDocument();
    expect(screen.getByText("Nova ficha")).toBeInTheDocument();
  });
});

describe("Skeleton", () => {
  it("SkeletonTableRows gera linhas × colunas corretas", () => {
    const { container } = render(<SkeletonTableRows linhas={3} colunas={4} />);
    expect(container.querySelectorAll("[data-skeleton]")).toHaveLength(12);
  });
});

describe("ErrorState", () => {
  it("role=alert + ícone de alerta + retry opcional", () => {
    const onRetry = vi.fn();
    render(<ErrorState descricao="Falha ao carregar dados." onRetry={onRetry} />);
    expect(screen.getByRole("alert").querySelector("svg[aria-hidden='true']")).not.toBeNull();
    fireEvent.click(screen.getByText("Tentar de novo"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
